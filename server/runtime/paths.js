'use strict';
// Fixed server directories, independent of where the requiring file lives.
// Code that used to build paths from __dirname inside server/controllers uses CONTROLLERS_DIR, so moving
// those files into server/modules/<domain>/ cannot change a single resolved path (temp dirs, python scripts,
// worker files, PDF templates, upload folders all keep their exact locations).
const path = require('path');

const SERVER_DIR = path.resolve(__dirname, '..');
const CONTROLLERS_DIR = path.join(SERVER_DIR, 'controllers');

module.exports = { SERVER_DIR, CONTROLLERS_DIR };
