const { execSync } = require('child_process');

const dbUrl = process.env.PRODUCTION_DATABASE_URL;

if (!dbUrl?.trim()) {
  console.error('PRODUCTION_DATABASE_URL must be set before updating Vercel.');
  process.exit(1);
}

if (process.env.CONFIRM_PRODUCTION_DATABASE_UPDATE !== 'yes') {
  console.error('Set CONFIRM_PRODUCTION_DATABASE_UPDATE=yes only after verifying the target project and database.');
  process.exit(1);
}

console.log('Removing old DATABASE_URL...');
try {
  execSync('vercel env rm DATABASE_URL production --yes', { stdio: 'pipe' });
} catch (e) {
  console.error('Unable to remove the existing DATABASE_URL; no replacement was attempted.');
  process.exit(1);
}

console.log('Adding new DATABASE_URL...');
try {
  execSync('vercel env add DATABASE_URL production', {
    input: dbUrl,
    stdio: 'pipe',
  });
} catch (e) {
  console.error('Unable to add DATABASE_URL; restore the Vercel Production setting before deploying.');
  process.exit(1);
}

console.log('Done!');
