const path = require("node:path");

const bundledUploads = path.join(__dirname, "uploads");

// Keep uploaded files outside the deployed application package on Azure.
const uploadDirectory = process.env.CNC_UPLOAD_DIRECTORY || (
  process.env.WEBSITE_SITE_NAME
    ? path.join(process.env.HOME || "/home", "data", "cnc", "uploads")
    : bundledUploads
);

module.exports = { uploadDirectory, bundledUploads };
