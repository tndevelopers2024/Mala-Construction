const mongoose = require('mongoose');
const attendanceRepo = require('../repositories/attendance.repository');
const Attendance = require('../models/Attendance');
const Profession = require('../models/Profession');
const Worker = require('../models/Worker');
const Site = require('../models/Site');
const ApiError = require('../utils/ApiError');
const { resolveSiteScope, assertSiteAccess } = require('../utils/siteScope');
const { recordActivity, logActivity } = require('./auditLogService');
const { uploadBuffer, deleteAsset } = require('./uploadService');

function calculateWorkingHours(inTime = '09:00', outTime = '18:00') {
  if (!inTime || !outTime) return 8;

  const [inH, inM] = inTime.split(':').map(Number);
  const [outH, outM] = outTime.split(':').map(Number);

  if (isNaN(inH) || isNaN(inM) || isNaN(outH) || isNaN(outM)) return 8;

  let inMinutes = inH * 60 + inM;
  let outMinutes = outH * 60 + outM;

  if (outMinutes < inMinutes) {
    outMinutes += 24 * 60; // Overnight shift
  }

  const diffMinutes = outMinutes - inMinutes;
  const hours = diffMinutes / 60;
  return Math.round(hours * 100) / 100;
}

function calculateFinancials(status = 'present', dailyWage = 0, overtimeHours = 0) {
  const wage = Number(dailyWage) || 0;
  const otHours = Number(overtimeHours) || 0;
  const hourlyRate = wage > 0 ? wage / 8 : 0;
  const overtimeAmount = Math.round((otHours * hourlyRate) * 100) / 100;

  const baseWage = status === 'halfDay' ? wage * 0.5 : wage;
  const totalAmount = Math.round((baseWage + overtimeAmount) * 100) / 100;

  return {
    overtimeAmount,
    totalAmount,
    dailyLabourCost: totalAmount,
  };
}

async function recordAttendance(data, actor, file) {
  const {
    site,
    date,
    contractor,
    profession,
    worker: workerRef,   // optional Worker Master FK
    workerName: rawWorkerName = '',
    mobileNumber: rawMobileNumber = '',
    gender = 'unspecified',
    inTime = '09:00',
    outTime = '18:00',
    dailyWage: rawDailyWage = 0,
    status = 'present',
    overtimeHours = 0,
    remarks = '',
  } = data;

  if (!site) throw ApiError.badRequest('Project site is required');
  if (!profession) throw ApiError.badRequest('Profession / Trade is required');
  if (!date) throw ApiError.badRequest('Attendance date is required');

  assertSiteAccess(actor, site);

  // --- Worker Master integration ---
  let resolvedWorkerName = rawWorkerName;
  let resolvedMobileNumber = rawMobileNumber;
  let resolvedDailyWage = rawDailyWage;
  let resolvedProfession = profession;
  let resolvedWorkerRef = null;

  if (workerRef) {
    // Validate worker belongs to this site
    const workerDoc = await Worker.findOne({
      _id: workerRef,
      $or: [{ sites: site }, { site: site }],
      isDeleted: false,
    });
    if (!workerDoc) throw ApiError.badRequest('Worker not found or does not belong to this site');

    resolvedWorkerRef = workerDoc._id;
    resolvedWorkerName = rawWorkerName || workerDoc.name;
    resolvedMobileNumber = rawMobileNumber || workerDoc.phone;
    resolvedDailyWage = rawDailyWage || workerDoc.dailyWage;
    resolvedProfession = profession || workerDoc.profession;
  }

  // Check for duplicate attendance (by worker FK, name, or phone)
  const attendanceDate = new Date(date);
  const dayStart = new Date(attendanceDate); dayStart.setHours(0, 0, 0, 0);
  const dayEnd = new Date(attendanceDate); dayEnd.setHours(23, 59, 59, 999);

  const nameToCheck = (resolvedWorkerName || '').trim();
  const phoneToCheck = (resolvedMobileNumber || '').trim();

  const dupConditions = [];
  if (resolvedWorkerRef) dupConditions.push({ worker: resolvedWorkerRef });
  if (nameToCheck) dupConditions.push({ workerName: new RegExp(`^${nameToCheck}$`, 'i') });
  if (phoneToCheck && phoneToCheck.length >= 5) dupConditions.push({ mobileNumber: phoneToCheck });

  if (dupConditions.length > 0) {
    const dup = await Attendance.findOne({
      site,
      date: { $gte: dayStart, $lte: dayEnd },
      isDeleted: false,
      $or: dupConditions,
    });
    if (dup) throw ApiError.conflict(`This worker has already been added to today's attendance.`);
  }

  let profName = '';
  const profDoc = await Profession.findById(resolvedProfession);
  if (profDoc) profName = profDoc.name;

  const workingHours = calculateWorkingHours(inTime, outTime);
  const { overtimeAmount, totalAmount, dailyLabourCost } = calculateFinancials(
    status,
    resolvedDailyWage,
    overtimeHours
  );

  let attachment = null;
  if (file) {
    attachment = await uploadBuffer(
      file.buffer,
      'mala-erp/attendance/attachments',
      file.mimetype === 'application/pdf' ? 'raw' : 'image'
    );
  }

  const payload = {
    site,
    date: new Date(date),
    worker: resolvedWorkerRef,
    contractor: contractor ? contractor.trim() : 'Direct / In-House',
    profession: resolvedProfession,
    professionName: profName,
    workerName: resolvedWorkerName ? resolvedWorkerName.trim() : '',
    mobileNumber: resolvedMobileNumber ? resolvedMobileNumber.trim() : '',
    gender: ['male', 'female', 'other'].includes(gender) ? gender : 'unspecified',
    inTime,
    outTime,
    workingHours,
    status,
    dailyWage: Number(resolvedDailyWage) || 0,
    overtimeHours: Number(overtimeHours) || 0,
    overtimeAmount,
    totalAmount,
    dailyLabourCost,
    remarks: remarks ? remarks.trim() : '',
    attachment,
    markedBy: actor._id,
  };

  let record = await attendanceRepo.create(payload);
  record = await attendanceRepo.findById(record._id);

  await logActivity({
    actor,
    site,
    action: 'create',
    entityType: 'Attendance',
    entityId: record._id,
    description: `Logged labour entry for ${record.workerName || 'Worker'} (${record.contractor})`,
  });

  return record;
}

async function recordBatchAttendance(payload, actor) {
  const {
    site,
    date,
    contractor = 'Direct / In-House',
    profession,
    inTime = '09:00',
    outTime = '18:00',
    dailyWage = 0,
    workers = [],
  } = payload;

  if (!site) throw ApiError.badRequest('Project site is required');
  if (!profession) throw ApiError.badRequest('Profession is required');
  if (!date) throw ApiError.badRequest('Date is required');
  if (!Array.isArray(workers) || workers.length === 0) {
    throw ApiError.badRequest('At least one worker entry is required for batch creation');
  }

  assertSiteAccess(actor, site);

  let profName = '';
  const profDoc = await Profession.findById(profession);
  if (profDoc) profName = profDoc.name;

  const attendanceDate = new Date(date);
  const dayStart = new Date(attendanceDate); dayStart.setHours(0, 0, 0, 0);
  const dayEnd = new Date(attendanceDate); dayEnd.setHours(23, 59, 59, 999);
  const commonWorkingHours = calculateWorkingHours(inTime, outTime);
  const contractorName = contractor ? contractor.trim() : 'Direct / In-House';

  // Collect worker FK refs, names, and phone numbers already present in DB for today
  const workerRefs = workers.map((w) => w.worker).filter(Boolean);
  const existingWorkerAttendance = new Set();
  const existingWorkerNames = new Set();
  const existingWorkerPhones = new Set();

  const existingInDb = await Attendance.find({
    site,
    date: { $gte: dayStart, $lte: dayEnd },
    isDeleted: false,
  }).select('worker workerName mobileNumber');

  existingInDb.forEach((e) => {
    if (e.worker) existingWorkerAttendance.add(e.worker.toString());
    if (e.workerName) existingWorkerNames.add(e.workerName.trim().toLowerCase());
    if (e.mobileNumber && e.mobileNumber.trim().length >= 5) existingWorkerPhones.add(e.mobileNumber.trim());
  });

  // Resolve worker details for each row
  const workerDocCache = {};
  const workerDocIds = [...new Set(workerRefs.map(String))];
  if (workerDocIds.length > 0) {
    const docs = await Worker.find({
      _id: { $in: workerDocIds },
      $or: [{ sites: site }, { site: site }],
      isDeleted: false,
    }).select('_id name phone profession dailyWage workerId');
    docs.forEach((d) => { workerDocCache[d._id.toString()] = d; });
  }

  const duplicates = [];
  const documentsToInsert = [];

  for (const w of workers) {
    const workerRef = w.worker || null;
    let resolvedWorkerName = w.workerName || '';
    let resolvedMobileNumber = w.mobileNumber || '';
    let resolvedWage = Number(w.dailyWage ?? dailyWage) || 0;
    let resolvedWorkerRef = null;
    let resolvedProfession = w.profession || profession;

    if (workerRef) {
      const workerStr = workerRef.toString();
      const wDoc = workerDocCache[workerStr];
      if (wDoc) {
        resolvedWorkerRef = wDoc._id;
        resolvedWorkerName = w.workerName || wDoc.name;
        resolvedMobileNumber = w.mobileNumber || wDoc.phone;
        resolvedWage = Number(w.dailyWage) || wDoc.dailyWage;
        resolvedProfession = w.profession || wDoc.profession;
      }
    }

    const refStr = resolvedWorkerRef ? resolvedWorkerRef.toString() : workerRef ? workerRef.toString() : null;
    const nameStr = (resolvedWorkerName || '').trim().toLowerCase();
    const phoneStr = (resolvedMobileNumber || '').trim();

    const isDup =
      (refStr && existingWorkerAttendance.has(refStr)) ||
      (nameStr && existingWorkerNames.has(nameStr)) ||
      (phoneStr && phoneStr.length >= 5 && existingWorkerPhones.has(phoneStr));

    if (isDup) {
      duplicates.push(resolvedWorkerName || 'Worker');
      continue; // skip duplicate
    }

    if (refStr) existingWorkerAttendance.add(refStr);
    if (nameStr) existingWorkerNames.add(nameStr);
    if (phoneStr && phoneStr.length >= 5) existingWorkerPhones.add(phoneStr);

    const workerStatus = w.status || 'present';
    const workerOtHours = Number(w.overtimeHours) || 0;
    const workerInTime = w.inTime || inTime;
    const workerOutTime = w.outTime || outTime;
    const hours = calculateWorkingHours(workerInTime, workerOutTime) || commonWorkingHours;

    // Resolve profession name for this row
    let rowProfName = profName;
    if (resolvedProfession && resolvedProfession.toString() !== profession.toString()) {
      const rowProfDoc = await Profession.findById(resolvedProfession);
      if (rowProfDoc) rowProfName = rowProfDoc.name;
    }

    const { overtimeAmount, totalAmount, dailyLabourCost } = calculateFinancials(
      workerStatus,
      resolvedWage,
      workerOtHours
    );

    documentsToInsert.push({
      site,
      date: attendanceDate,
      worker: resolvedWorkerRef,
      contractor: contractorName,
      profession: resolvedProfession,
      professionName: rowProfName,
      workerName: resolvedWorkerName ? resolvedWorkerName.trim() : '',
      mobileNumber: resolvedMobileNumber ? resolvedMobileNumber.trim() : '',
      gender: 'unspecified',
      inTime: workerInTime,
      outTime: workerOutTime,
      workingHours: hours,
      status: workerStatus,
      dailyWage: resolvedWage,
      overtimeHours: workerOtHours,
      overtimeAmount,
      totalAmount,
      dailyLabourCost,
      remarks: w.remarks ? w.remarks.trim() : '',
      markedBy: actor._id,
    });
  }

  if (duplicates.length > 0 && documentsToInsert.length === 0) {
    throw ApiError.conflict(`All workers already have attendance for this date: ${duplicates.join(', ')}`);
  }

  if (documentsToInsert.length === 0) {
    throw ApiError.badRequest('No valid worker entries to save (all were duplicates or invalid)');
  }

  const inserted = await attendanceRepo.createMany(documentsToInsert);

  await logActivity({
    actor,
    site,
    action: 'create',
    entityType: 'Attendance',
    entityId: inserted[0]?._id,
    description: `Batch logged ${inserted.length} workers for profession "${profName}"${duplicates.length ? ` (${duplicates.length} skipped as duplicates)` : ''}`,
  });

  return { inserted, skippedDuplicates: duplicates };
}

async function getAttendanceList(queryParams, actor) {
  const {
    siteId,
    date,
    period,
    startDate,
    endDate,
    contractor,
    professionId,
    search,
    status,
    page = 1,
    limit = 20,
    sortBy = 'date',
    sortOrder = 'desc',
    showDeleted,
  } = queryParams;

  const siteFilter = resolveSiteScope(actor, siteId);
  const query = { ...siteFilter };

  if (status) {
    query.status = status;
  }

  if (professionId) {
    query.profession = professionId;
  }

  if (contractor) {
    query.contractor = new RegExp(`^${contractor.trim().replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}$`, 'i');
  }

  // Date / Period filters
  if (startDate || endDate || period === 'custom') {
    const range = {};
    if (startDate) range.$gte = new Date(startDate);
    if (endDate) {
      const end = new Date(endDate);
      end.setHours(23, 59, 59, 999);
      range.$lte = end;
    }
    if (Object.keys(range).length > 0) query.date = range;
  } else if (date) {
    const start = new Date(date);
    start.setHours(0, 0, 0, 0);
    const end = new Date(date);
    end.setHours(23, 59, 59, 999);
    query.date = { $gte: start, $lte: end };
  } else if (period === 'today') {
    const start = new Date();
    start.setHours(0, 0, 0, 0);
    const end = new Date();
    end.setHours(23, 59, 59, 999);
    query.date = { $gte: start, $lte: end };
  } else if (period === 'week') {
    const start = new Date();
    start.setDate(start.getDate() - 7);
    start.setHours(0, 0, 0, 0);
    const end = new Date();
    end.setHours(23, 59, 59, 999);
    query.date = { $gte: start, $lte: end };
  } else if (period === 'month') {
    const start = new Date();
    start.setDate(1);
    start.setHours(0, 0, 0, 0);
    const end = new Date();
    end.setHours(23, 59, 59, 999);
    query.date = { $gte: start, $lte: end };
  }

  // Search filter
  if (search) {
    const regex = new RegExp(search.trim(), 'i');
    query.$or = [
      { workerName: regex },
      { contractor: regex },
      { mobileNumber: regex },
      { remarks: regex },
    ];
  }

  const sort = { [sortBy]: sortOrder === 'asc' ? 1 : -1 };
  const pagination = { page: Number(page) || 1, limit: Number(limit) || 20, sort };

  return attendanceRepo.findAll(query, pagination, showDeleted === 'true' || showDeleted === true);
}

async function getAttendanceById(id, actor) {
  const record = await attendanceRepo.findById(id);
  if (!record) throw ApiError.notFound('Attendance record not found');
  assertSiteAccess(actor, record.site._id || record.site);
  return record;
}

async function updateAttendance(id, data, actor, file) {
  const existing = await attendanceRepo.findById(id);
  if (!existing) throw ApiError.notFound('Attendance record not found');

  assertSiteAccess(actor, existing.site._id || existing.site);

  const {
    contractor = existing.contractor,
    workerName = existing.workerName,
    mobileNumber = existing.mobileNumber,
    gender = existing.gender,
    inTime = existing.inTime,
    outTime = existing.outTime,
    dailyWage = existing.dailyWage,
    status = existing.status,
    overtimeHours = existing.overtimeHours,
    remarks = existing.remarks,
    profession = existing.profession?._id || existing.profession,
  } = data;

  let profName = existing.professionName;
  if (profession && profession !== (existing.profession?._id || existing.profession)?.toString()) {
    const profDoc = await Profession.findById(profession);
    if (profDoc) profName = profDoc.name;
  }

  const workingHours = calculateWorkingHours(inTime, outTime);
  const { overtimeAmount, totalAmount, dailyLabourCost } = calculateFinancials(
    status,
    dailyWage,
    overtimeHours
  );

  let attachment = existing.attachment;
  if (file) {
    if (existing.attachment?.publicId) {
      await deleteAsset(existing.attachment.publicId, existing.attachment.url?.endsWith('.pdf') ? 'raw' : 'image');
    }
    attachment = await uploadBuffer(
      file.buffer,
      'mala-erp/attendance/attachments',
      file.mimetype === 'application/pdf' ? 'raw' : 'image'
    );
  }

  const payload = {
    contractor: contractor ? contractor.trim() : 'Direct / In-House',
    workerName: workerName ? workerName.trim() : '',
    mobileNumber: mobileNumber ? mobileNumber.trim() : '',
    gender: ['male', 'female', 'other'].includes(gender) ? gender : 'unspecified',
    inTime,
    outTime,
    workingHours,
    dailyWage: Number(dailyWage) || 0,
    status,
    overtimeHours: Number(overtimeHours) || 0,
    overtimeAmount,
    totalAmount,
    dailyLabourCost,
    remarks: remarks ? remarks.trim() : '',
    profession,
    professionName: profName,
    attachment,
  };

  const updated = await attendanceRepo.updateById(id, payload);

  await logActivity({
    actor,
    site: existing.site._id || existing.site,
    action: 'updated',
    entityType: 'Attendance',
    entityId: id,
    description: `Updated labour entry for ${updated.workerName || 'Worker'} (${updated.contractor})`,
  });

  return updated;
}

async function deleteAttendance(id, actor) {
  const existing = await attendanceRepo.findById(id);
  if (!existing) throw ApiError.notFound('Attendance record not found');

  assertSiteAccess(actor, existing.site._id || existing.site);

  const deleted = await attendanceRepo.softDelete(id, actor._id);

  await logActivity({
    actor,
    site: existing.site._id || existing.site,
    action: 'deleted',
    entityType: 'Attendance',
    entityId: id,
    description: `Deleted labour entry for ${existing.workerName || 'Worker'}`,
  });

  return deleted;
}

async function getAttendanceStats(queryParams, actor) {
  const siteFilter = resolveSiteScope(actor, queryParams?.siteId);
  return attendanceRepo.getStats(siteFilter);
}

async function getWeeklyReport(queryParams, actor) {
  const { siteId, startDate, endDate, contractor } = queryParams;
  const siteFilter = resolveSiteScope(actor, siteId);

  const matchFilter = { ...siteFilter };

  if (contractor) {
    matchFilter.contractor = new RegExp(`^${contractor.trim().replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}$`, 'i');
  }

  const now = new Date();
  let start = startDate ? new Date(startDate) : null;
  let end = endDate ? new Date(endDate) : null;

  if (!start) {
    start = new Date(now);
    start.setDate(start.getDate() - 7);
    start.setHours(0, 0, 0, 0);
  }
  if (!end) {
    end = new Date(now);
    end.setHours(23, 59, 59, 999);
  }

  matchFilter.date = { $gte: start, $lte: end };

  const report = await attendanceRepo.getWeeklyReportData(matchFilter);
  return {
    period: { start, end },
    ...report,
  };
}

async function getContractors(queryParams, actor) {
  const siteFilter = resolveSiteScope(actor, queryParams?.siteId);
  return attendanceRepo.getDistinctContractors(siteFilter);
}

/**
 * Returns workers who had attendance on the most recent date before `date` for the same site.
 * Used for the "Copy Previous Day" feature — read-only, never modifies any records.
 */
async function getPreviousDayWorkers(queryParams, actor) {
  const { siteId, date } = queryParams;
  const siteFilter = resolveSiteScope(actor, siteId);
  const targetSiteId = siteFilter.site || (actor.role === 'site_admin' ? actor.assignedSite : null);

  const { dayStart: targetDate } = parseDayBounds(date);

  const lastRecord = await Attendance.findOne({
    site: targetSiteId,
    date: { $lt: targetDate },
    isDeleted: false,
  })
    .sort({ date: -1 })
    .select('date');

  if (!lastRecord) return [];

  const prevDate = new Date(lastRecord.date);
  const prevStart = new Date(prevDate); prevStart.setHours(0, 0, 0, 0);
  const prevEnd = new Date(prevDate); prevEnd.setHours(23, 59, 59, 999);

  const records = await Attendance.find({
    site: targetSiteId,
    date: { $gte: prevStart, $lte: prevEnd },
    isDeleted: false,
  })
    .populate([
      { path: 'profession', select: 'name _id' },
      { path: 'worker', select: 'workerId name phone dailyWage status workerCount' },
    ])
    .sort({ workerName: 1 });

  return records.map((r) => ({
    worker: r.worker?._id || r.worker,
    workerLeaderName: r.workerName || r.worker?.name || '',
    profession: r.profession,
    professionName: r.professionName || r.profession?.name || '',
    workerCount: r.workerCount ?? r.worker?.workerCount ?? 1,
    dailyWage: r.dailyWage ?? r.worker?.dailyWage ?? 0,
    prevDate: prevStart.toISOString().slice(0, 10),
  }));
}

function parseDayBounds(dateInput) {
  let isoDateStr, y, m, d;
  if (typeof dateInput === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(dateInput)) {
    const parts = dateInput.split('-').map(Number);
    y = parts[0]; m = parts[1] - 1; d = parts[2];
    isoDateStr = dateInput;
  } else {
    const dt = dateInput ? new Date(dateInput) : new Date();
    y = dt.getFullYear(); m = dt.getMonth(); d = dt.getDate();
    isoDateStr = `${y}-${String(m + 1).padStart(2, '0')}-${String(d).padStart(2, '0')}`;
  }

  const localStart = new Date(y, m, d, 0, 0, 0, 0);
  const localEnd = new Date(y, m, d, 23, 59, 59, 999);

  const utcStart = new Date(Date.UTC(y, m, d, 0, 0, 0, 0));
  const utcEnd = new Date(Date.UTC(y, m, d, 23, 59, 59, 999));

  const queryStart = localStart < utcStart ? localStart : utcStart;
  const queryEnd = localEnd > utcEnd ? localEnd : utcEnd;

  return { dayStart: localStart, queryStart, queryEnd, isoDateStr };
}

async function getDailyAttendance(queryParams, actor) {
  const { siteId, date } = queryParams;
  const siteFilter = resolveSiteScope(actor, siteId);
  const targetSiteId = siteFilter.site || null;

  const { dayStart, queryStart, queryEnd, isoDateStr } = parseDayBounds(date);

  // Case 1: Specific site attendance query
  if (targetSiteId) {
    const sitesQuery = { $or: [{ sites: targetSiteId }, { site: targetSiteId }] };
    const leaders = await Worker.find({
      ...sitesQuery,
      status: 'active',
      isDeleted: false,
    })
      .populate('profession', 'name')
      .populate('sites', 'name code')
      .populate('site', 'name code')
      .sort({ name: 1 });

    const attendanceQuery = {
      site: targetSiteId,
      date: { $gte: queryStart, $lte: queryEnd },
      isDeleted: false,
    };

    const existingRecords = await Attendance.find(attendanceQuery).populate('profession', 'name');

    const attendanceMap = new Map();
    existingRecords.forEach((rec) => {
      if (rec.worker && rec.date) {
        const recDateObj = new Date(rec.date);
        const recLocal = `${recDateObj.getFullYear()}-${String(recDateObj.getMonth() + 1).padStart(2, '0')}-${String(recDateObj.getDate()).padStart(2, '0')}`;
        const recUTC = recDateObj.toISOString().slice(0, 10);
        if (recLocal === isoDateStr || recUTC === isoDateStr) {
          attendanceMap.set(rec.worker.toString(), rec);
        }
      }
    });

    let totalWorkers = 0;
    let totalLabourExpense = 0;
    let presentLeaders = 0;
    let markedCount = 0;

    const leaderRows = leaders.map((leader) => {
      const rec = attendanceMap.get(leader._id.toString());
      const isMarked = !!rec;
      if (isMarked) markedCount++;
      const workerCount = isMarked ? (rec.workerCount ?? 0) : (leader.workerCount ?? 1);
      const dailyWage = isMarked ? (rec.dailyWage ?? 0) : (leader.dailyWage ?? 0);
      const status = isMarked ? (rec.status || (rec.workerCount > 0 ? 'present' : 'absent')) : 'not_marked';
      const totalAmount = isMarked ? (rec.totalAmount ?? workerCount * dailyWage) : 0;

      if (isMarked && (status === 'present' || workerCount > 0)) {
        presentLeaders++;
        totalWorkers += workerCount;
        totalLabourExpense += totalAmount;
      }

      const assignedSite = (leader.sites && leader.sites.find((s) => s._id?.toString() === targetSiteId?.toString())) || leader.site || (leader.sites && leader.sites[0]);
      const siteObj = assignedSite
        ? { _id: assignedSite._id, name: assignedSite.name, code: assignedSite.code }
        : (leader.site ? { _id: leader.site._id, name: leader.site.name, code: leader.site.code } : null);

      return {
        _id: rec ? rec._id.toString() : `${targetSiteId}_${leader._id.toString()}`,
        worker: leader._id,
        workerId: leader.workerId,
        name: leader.name,
        photo: leader.photo,
        profession: leader.profession,
        site: siteObj,
        defaultWorkerCount: leader.workerCount ?? 1,
        workerCount,
        dailyWage,
        status,
        totalAmount,
        attendanceId: rec ? rec._id : null,
        isMarked,
        remarks: rec ? rec.remarks || '' : '',
        overtimeHours: rec ? rec.overtimeHours || 0 : 0,
        overtimeAmount: rec ? rec.overtimeAmount || 0 : 0,
      };
    });

    return {
      date: isoDateStr,
      siteId: targetSiteId,
      summary: {
        totalLeaders: leaders.length,
        presentLeaders,
        totalWorkers,
        totalLabourExpense,
        markedCount,
      },
      leaders: leaderRows,
    };
  }

  // Case 2: ALL SITES COMBINED (targetSiteId is null)
  const activeSites = await Site.find({ status: 'active', isDeleted: false }).sort({ name: 1 });
  const allActiveWorkers = await Worker.find({ status: 'active', isDeleted: false })
    .populate('profession', 'name')
    .populate('sites', 'name code')
    .populate('site', 'name code')
    .sort({ name: 1 });

  const existingRecords = await Attendance.find({
    date: { $gte: queryStart, $lte: queryEnd },
    isDeleted: false,
  })
    .populate('site', 'name code')
    .populate('profession', 'name');

  const attendanceKeyMap = new Map();
  let totalWorkers = 0;
  let totalLabourExpense = 0;
  const presentWorkerIds = new Set();
  let markedCount = 0;

  existingRecords.forEach((rec) => {
    if (rec.worker && rec.date) {
      const recDateObj = new Date(rec.date);
      const recLocal = `${recDateObj.getFullYear()}-${String(recDateObj.getMonth() + 1).padStart(2, '0')}-${String(recDateObj.getDate()).padStart(2, '0')}`;
      const recUTC = recDateObj.toISOString().slice(0, 10);
      if (recLocal === isoDateStr || recUTC === isoDateStr) {
        const sId = (rec.site?._id || rec.site)?.toString();
        const wId = (rec.worker?._id || rec.worker)?.toString();
        if (sId && wId) {
          attendanceKeyMap.set(`${sId}_${wId}`, rec);
          markedCount++;
          const isPresent = rec.status === 'present' || (rec.workerCount || 0) > 0;
          if (isPresent) {
            totalWorkers += (rec.workerCount || 0);
            totalLabourExpense += (rec.totalAmount || 0);
            presentWorkerIds.add(wId);
          }
        }
      }
    }
  });

  const leaderRows = [];
  activeSites.forEach((site) => {
    const siteIdStr = site._id.toString();
    const siteLeaders = allActiveWorkers.filter((w) => {
      const hasInSites = w.sites && w.sites.some((s) => (s._id || s).toString() === siteIdStr);
      const hasInSite = w.site && (w.site._id || w.site).toString() === siteIdStr;
      return hasInSites || hasInSite;
    });

    siteLeaders.forEach((leader) => {
      const key = `${siteIdStr}_${leader._id.toString()}`;
      const rec = attendanceKeyMap.get(key);
      const isMarked = !!rec;
      const workerCount = isMarked ? (rec.workerCount ?? 0) : (leader.workerCount ?? 1);
      const dailyWage = isMarked ? (rec.dailyWage ?? 0) : (leader.dailyWage ?? 0);
      const status = isMarked ? (rec.status || (rec.workerCount > 0 ? 'present' : 'absent')) : 'not_marked';
      const totalAmount = isMarked ? (rec.totalAmount ?? workerCount * dailyWage) : 0;

      leaderRows.push({
        _id: rec ? rec._id.toString() : key,
        worker: leader._id,
        workerId: leader.workerId,
        name: leader.name,
        photo: leader.photo,
        profession: rec?.profession || leader.profession,
        site: { _id: site._id, name: site.name, code: site.code },
        defaultWorkerCount: leader.workerCount ?? 1,
        workerCount,
        dailyWage,
        status,
        totalAmount,
        attendanceId: rec ? rec._id : null,
        isMarked,
        remarks: rec ? rec.remarks || '' : '',
        overtimeHours: rec ? rec.overtimeHours || 0 : 0,
        overtimeAmount: rec ? rec.overtimeAmount || 0 : 0,
      });
    });
  });

  leaderRows.sort((a, b) => {
    const siteComp = (a.site?.name || '').localeCompare(b.site?.name || '');
    if (siteComp !== 0) return siteComp;
    return (a.name || '').localeCompare(b.name || '');
  });

  return {
    date: isoDateStr,
    siteId: null,
    summary: {
      totalLeaders: allActiveWorkers.length,
      presentLeaders: presentWorkerIds.size,
      totalWorkers,
      totalLabourExpense,
      markedCount,
    },
    leaders: leaderRows,
  };
}

async function saveDailyAttendance(payload, actor) {
  const { site: siteId, date, records = [] } = payload;
  const targetSiteId = siteId || (actor.role === 'site_admin' ? actor.assignedSite : null);
  if (!targetSiteId) throw ApiError.badRequest('Project site is required');
  if (!mongoose.Types.ObjectId.isValid(targetSiteId)) {
    throw ApiError.badRequest('Invalid project site ID');
  }
  if (!date) throw ApiError.badRequest('Date is required');

  assertSiteAccess(actor, targetSiteId);

  const { dayStart, isoDateStr } = parseDayBounds(date);

  const savedRecords = [];

  for (const item of records) {
    const rawWorkerId = item.worker?._id || item.worker;
    if (!rawWorkerId) continue;
    if (!mongoose.Types.ObjectId.isValid(rawWorkerId)) {
      throw ApiError.badRequest(`Invalid worker ID: ${rawWorkerId}`);
    }

    const workerDoc = await Worker.findOne({
      _id: rawWorkerId,
      $or: [{ sites: targetSiteId }, { site: targetSiteId }],
      isDeleted: false,
    });
    if (!workerDoc) continue;

    const count = Number(item.workerCount) >= 0 ? Number(item.workerCount) : (workerDoc.workerCount ?? 1);
    const wage = item.dailyWage !== undefined && item.dailyWage !== null ? Number(item.dailyWage) : (workerDoc.dailyWage ?? 0);
    const recStatus = count > 0 ? 'present' : 'absent';
    // OT hours are per labour; paid at wage/8 per hour for every labour in the gang.
    const otHours = count > 0 ? Math.max(0, Number(item.overtimeHours) || 0) : 0;
    const otAmount = Math.round(count * otHours * (wage / 8) * 100) / 100;
    const totalCost = Math.round((count * wage + otAmount) * 100) / 100;

    let profName = '';
    if (workerDoc.profession) {
      const profDoc = await Profession.findById(workerDoc.profession);
      if (profDoc) profName = profDoc.name;
    }

    const updated = await Attendance.findOneAndUpdate(
      {
        site: targetSiteId,
        date: dayStart,
        worker: workerDoc._id,
      },
      {
        $set: {
          site: targetSiteId,
          date: dayStart,
          worker: workerDoc._id,
          workerLeaderName: workerDoc.name,
          workerName: workerDoc.name,
          mobileNumber: workerDoc.phone || '',
          profession: workerDoc.profession,
          professionName: profName,
          status: recStatus,
          workerCount: count,
          dailyWage: wage,
          overtimeHours: otHours,
          overtimeAmount: otAmount,
          totalAmount: totalCost,
          dailyLabourCost: totalCost,
          remarks: item.remarks ? item.remarks.trim() : '',
          markedBy: actor._id,
          isDeleted: false,
        },
      },
      { upsert: true, new: true, setDefaultsOnInsert: true }
    );

    savedRecords.push(updated);
  }

  await logActivity({
    actor,
    site: targetSiteId,
    action: 'create',
    entityType: 'Attendance',
    description: `Saved daily attendance for ${savedRecords.length} worker leader(s) on ${isoDateStr}`,
  });

  return getDailyAttendance({ siteId: targetSiteId, date }, actor);
}

async function getAttendanceHistory(queryParams, actor) {
  const {
    siteId,
    period,
    startDate,
    endDate,
    professionId,
    status,
    search,
    page = 1,
    limit = 20,
    sortBy = 'date',
    sortOrder = 'desc',
  } = queryParams;

  const siteFilter = resolveSiteScope(actor, siteId);
  const filterQuery = {
    ...siteFilter,
    isDeleted: false,
  };

  if (status) {
    filterQuery.status = status;
  }

  if (professionId) {
    filterQuery.profession = professionId;
  }

  // Date range handling
  const now = new Date();
  if (startDate || endDate || period === 'custom') {
    const range = {};
    if (startDate) {
      const s = new Date(startDate);
      s.setHours(0, 0, 0, 0);
      range.$gte = s;
    }
    if (endDate) {
      const e = new Date(endDate);
      e.setHours(23, 59, 59, 999);
      range.$lte = e;
    }
    if (Object.keys(range).length > 0) filterQuery.date = range;
  } else if (period === 'today') {
    const start = new Date(now); start.setHours(0, 0, 0, 0);
    const end = new Date(now); end.setHours(23, 59, 59, 999);
    filterQuery.date = { $gte: start, $lte: end };
  } else if (period === 'week') {
    const start = new Date(now); start.setDate(start.getDate() - 7); start.setHours(0, 0, 0, 0);
    const end = new Date(now); end.setHours(23, 59, 59, 999);
    filterQuery.date = { $gte: start, $lte: end };
  } else if (period === 'month') {
    const start = new Date(now); start.setDate(1); start.setHours(0, 0, 0, 0);
    const end = new Date(now); end.setHours(23, 59, 59, 999);
    filterQuery.date = { $gte: start, $lte: end };
  }

  // Search handling
  if (search && search.trim()) {
    const regex = new RegExp(search.trim(), 'i');
    filterQuery.$or = [
      { workerName: regex },
      { contractor: regex },
      { mobileNumber: regex },
      { remarks: regex },
      { professionName: regex },
    ];
  }

  // Sort mapping
  let sortField = sortBy;
  if (sortBy === 'workerName' || sortBy === 'worker') sortField = 'workerName';
  else if (sortBy === 'totalCost' || sortBy === 'amount') sortField = 'totalAmount';
  else if (sortBy === 'date') sortField = 'date';

  const sort = { [sortField]: sortOrder === 'asc' ? 1 : -1 };
  const numPage = Math.max(1, Number(page) || 1);
  const numLimit = Math.max(1, Number(limit) || 20);
  const skip = (numPage - 1) * numLimit;

  // Run queries in parallel: paginated items, count, and summary aggregation stats
  const [items, total, statsAgg] = await Promise.all([
    Attendance.find(filterQuery)
      .populate('site', 'name code')
      .populate('profession', 'name')
      .populate('worker', 'name phone workerId')
      .sort(sort)
      .skip(skip)
      .limit(numLimit),
    Attendance.countDocuments(filterQuery),
    Attendance.aggregate([
      { $match: filterQuery },
      {
        $group: {
          _id: null,
          uniqueDates: { $addToSet: { $dateToString: { format: '%Y-%m-%d', date: '$date' } } },
          totalCost: { $sum: '$totalAmount' },
          uniqueWorkers: {
            $addToSet: {
              $cond: [
                { $ifNull: ['$worker', false] },
                '$worker',
                '$workerName',
              ],
            },
          },
        },
      },
    ]),
  ]);

  const stats = statsAgg[0] || {};
  const totalDaysRecorded = stats.uniqueDates ? stats.uniqueDates.length : 0;
  const allTimeTotalLabourCost = Math.round((stats.totalCost || 0) * 100) / 100;
  const averageDailyLabourCost = totalDaysRecorded > 0 ? Math.round((allTimeTotalLabourCost / totalDaysRecorded) * 100) / 100 : 0;
  const totalUniqueWorkers = stats.uniqueWorkers ? stats.uniqueWorkers.length : 0;

  return {
    items,
    total,
    page: numPage,
    limit: numLimit,
    totalPages: Math.ceil(total / numLimit) || 1,
    summary: {
      totalDaysRecorded,
      allTimeTotalLabourCost,
      averageDailyLabourCost,
      totalUniqueWorkers,
    },
  };
}

const { localKey, dateKey: attendanceDateKey } = require('../utils/week');

/**
 * Weekly payroll for the Sunday → Saturday week containing `date`.
 * One row per worker leader with a per-day breakdown, OT and amount payable.
 */
async function getWeeklyPayroll(queryParams, actor) {
  const { siteId, date } = queryParams;
  const siteFilter = resolveSiteScope(actor, siteId);

  const { isoDateStr } = parseDayBounds(date);
  const [y, m, d] = isoDateStr.split('-').map(Number);
  const anchor = new Date(y, m - 1, d);
  const weekStart = new Date(y, m - 1, d - anchor.getDay()); // Sunday
  const days = [];
  for (let i = 0; i < 7; i += 1) {
    const dt = new Date(weekStart.getFullYear(), weekStart.getMonth(), weekStart.getDate() + i);
    days.push(localKey(dt));
  }
  const dayIndex = new Map(days.map((k, i) => [k, i]));

  const rangeStart = new Date(weekStart.getFullYear(), weekStart.getMonth(), weekStart.getDate() - 1);
  const rangeEnd = new Date(weekStart.getFullYear(), weekStart.getMonth(), weekStart.getDate() + 8);

  const records = await Attendance.find({
    ...siteFilter,
    isDeleted: false,
    date: { $gte: rangeStart, $lte: rangeEnd },
  })
    .populate('site', 'name code')
    .populate('profession', 'name')
    .populate('worker', 'name workerId');

  const rowMap = new Map();
  records.forEach((rec) => {
    const idx = dayIndex.get(attendanceDateKey(rec.date));
    if (idx === undefined) return;
    const count = rec.workerCount || 0;
    const isPresent = rec.status !== 'absent' && count > 0;

    const siteKey = (rec.site?._id || rec.site || '').toString();
    const workerKey = (rec.worker?._id || rec.worker || rec.workerName || '').toString();
    const key = `${siteKey}_${workerKey}`;
    if (!rowMap.has(key)) {
      rowMap.set(key, {
        worker: rec.worker?._id || rec.worker || null,
        workerId: rec.worker?.workerId || '',
        name: rec.workerName || rec.worker?.name || 'Worker',
        profession: rec.profession?.name || rec.professionName || '',
        site: rec.site ? { _id: rec.site._id, name: rec.site.name, code: rec.site.code } : null,
        daysPresent: 0,
        labourDays: 0,
        overtimeHours: 0,
        otLabourHours: 0,
        basePay: 0,
        overtimePay: 0,
        totalPay: 0,
        days: days.map((k) => ({ date: k, marked: false, workerCount: 0, overtimeHours: 0, amount: 0 })),
      });
    }
    const row = rowMap.get(key);
    const otHours = isPresent ? rec.overtimeHours || 0 : 0;
    const otPay = isPresent ? rec.overtimeAmount || 0 : 0;
    const total = isPresent ? rec.totalAmount || 0 : 0;

    row.days[idx] = {
      date: days[idx],
      marked: true,
      workerCount: isPresent ? count : 0,
      overtimeHours: otHours,
      amount: total,
    };
    if (isPresent) {
      row.daysPresent += 1;
      row.labourDays += count;
      row.overtimeHours += otHours;
      row.otLabourHours += otHours * count;
      row.overtimePay += otPay;
      row.totalPay += total;
      row.basePay += total - otPay;
    }
  });

  const round = (n) => Math.round(n * 100) / 100;
  const rows = Array.from(rowMap.values())
    .map((r) => ({
      ...r,
      overtimePay: round(r.overtimePay),
      basePay: round(r.basePay),
      totalPay: round(r.totalPay),
    }))
    .sort((a, b) => (a.site?.name || '').localeCompare(b.site?.name || '') || a.name.localeCompare(b.name));

  const summary = rows.reduce(
    (acc, r) => ({
      leaders: acc.leaders + 1,
      labourDays: acc.labourDays + r.labourDays,
      overtimeHours: acc.overtimeHours + r.overtimeHours,
      basePay: acc.basePay + r.basePay,
      overtimePay: acc.overtimePay + r.overtimePay,
      totalPay: acc.totalPay + r.totalPay,
    }),
    { leaders: 0, labourDays: 0, overtimeHours: 0, basePay: 0, overtimePay: 0, totalPay: 0 }
  );
  Object.keys(summary).forEach((k) => { summary[k] = round(summary[k]); });

  return { weekStart: days[0], weekEnd: days[6], days, rows, summary };
}

module.exports = {
  getWeeklyPayroll,
  recordAttendance,
  recordBatchAttendance,
  getAttendanceList,
  getAttendanceById,
  updateAttendance,
  deleteAttendance,
  getAttendanceStats,
  getWeeklyReport,
  getContractors,
  getPreviousDayWorkers,
  getDailyAttendance,
  saveDailyAttendance,
  getAttendanceHistory,
  calculateWorkingHours,
  calculateFinancials,
};
