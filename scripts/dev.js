const { spawn, execSync } = require('node:child_process');
const path = require('node:path');

const rootDir = path.resolve(__dirname, '..');

const services = [
  {
    name: 'server',
    cwd: path.join(rootDir, 'server'),
    color: '\x1b[36m', // cyan
  },
  {
    name: 'client',
    cwd: path.join(rootDir, 'client'),
    color: '\x1b[35m', // magenta
  },
];

const RESET = '\x1b[0m';
const children = [];
let shuttingDown = false;

function prefixStream(stream, target, label, color) {
  let buffer = '';
  stream.on('data', (chunk) => {
    buffer += chunk.toString();
    const lines = buffer.split(/\r?\n/);
    buffer = lines.pop() ?? '';
    for (const line of lines) {
      target.write(`${color}[${label}]${RESET} ${line}\n`);
    }
  });
  stream.on('end', () => {
    if (buffer.length > 0) {
      target.write(`${color}[${label}]${RESET} ${buffer}\n`);
      buffer = '';
    }
  });
}

function killChild(child) {
  if (!child || child.exitCode !== null || child.killed) {
    return;
  }
  if (process.platform === 'win32') {
    try {
      execSync(`taskkill /pid ${child.pid} /T /F`, { stdio: 'ignore' });
    } catch {
      // Process may have already exited.
    }
  } else {
    child.kill('SIGTERM');
  }
}

function shutdown(exitCode = 0) {
  if (shuttingDown) {
    return;
  }
  shuttingDown = true;
  for (const child of children) {
    killChild(child);
  }
  process.exit(exitCode);
}

process.on('SIGINT', () => shutdown(0));
process.on('SIGTERM', () => shutdown(0));

for (const service of services) {
  const child = spawn('npm run dev', {
    cwd: service.cwd,
    shell: true,
    stdio: ['inherit', 'pipe', 'pipe'],
    env: { ...process.env, FORCE_COLOR: '1' },
  });

  children.push(child);

  prefixStream(child.stdout, process.stdout, service.name, service.color);
  prefixStream(child.stderr, process.stderr, service.name, service.color);

  child.on('error', (err) => {
    process.stderr.write(
      `${service.color}[${service.name}]${RESET} Failed to start: ${err.message}\n`,
    );
    shutdown(1);
  });

  child.on('exit', (code, signal) => {
    if (shuttingDown) {
      return;
    }
    const reason = signal ? `signal ${signal}` : `code ${code ?? 0}`;
    process.stdout.write(
      `${service.color}[${service.name}]${RESET} Exited with ${reason}\n`,
    );
    shutdown(code ?? 0);
  });
}
