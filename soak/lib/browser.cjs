// One place that knows how to start Chromium, both on a developer machine and
// in the hosted runner where a fixed build is preinstalled.
const fs = require('fs');
const { chromium } = require('playwright');
const CANDIDATES = [process.env.POSEART_CHROMIUM, '/opt/pw-browsers/chromium'].filter(Boolean);
module.exports.launch = (opts = {}) => {
  const executablePath = CANDIDATES.find((p) => fs.existsSync(p));
  return chromium.launch({ ...(executablePath ? { executablePath } : {}), ...opts });
};
