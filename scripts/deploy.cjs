const fs = require('fs');
const path = require('path');
const os = require('os');
const { spawn } = require('child_process');

let token = process.env.VERCEL_TOKEN;

if (!token) {
  const defaultPaths = [
    path.join(os.homedir(), 'AppData', 'Roaming', 'com.vercel.cli', 'Data', 'auth.json'),
    path.join(os.homedir(), 'AppData', 'Roaming', 'xdg.data', 'com.vercel.cli', 'auth.json'),
    path.join(os.homedir(), '.vercel', 'auth.json')
  ];

  for (const p of defaultPaths) {
    if (fs.existsSync(p)) {
      try {
        const authData = JSON.parse(fs.readFileSync(p, 'utf8'));
        if (authData && authData.token) {
          token = authData.token;
          break;
        }
      } catch {}
    }
  }
}

const args = ['vercel', 'deploy', '--prod', '--yes'];
if (token) {
  args.push('--token', token);
}

console.log('🚀 Initiating Vercel production deployment for spsp-portal...');
const isWin = process.platform === 'win32';
const cmd = isWin ? 'npx.cmd' : 'npx';

function runDeploy(deployArgs) {
  const child = spawn(cmd, deployArgs, {
    shell: true,
    cwd: path.resolve(__dirname, '..'),
    stdio: 'inherit'
  });

  child.on('close', code => {
    if (code === 0) {
      console.log('\n✅ Deployment completed successfully!');
      process.exit(0);
    } else if (deployArgs.includes('--token') && !process.env.VERCEL_TOKEN) {
      console.warn('\n⚠️ Deployment with cached token failed. Retrying with Vercel CLI native credentials...');
      const fallbackArgs = ['vercel', 'deploy', '--prod', '--yes'];
      runDeploy(fallbackArgs);
    } else {
      console.error(`\n❌ Deployment failed with exit code ${code}`);
      process.exit(code);
    }
  });
}

runDeploy(args);
