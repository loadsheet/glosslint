import { execFileSync } from "node:child_process";
import { closeSync, mkdtempSync, openSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

const doctor = fileURLToPath(import.meta.resolve("vite-doctor/cli"));
const directory = mkdtempSync(join(tmpdir(), "glosslint-doctor-"));
let report;
try {
  const reportPath = join(directory, "report.json");
  const output = openSync(reportPath, "w");
  try {
    execFileSync(
      process.execPath,
      [doctor, ".", "--strict", "--config", "doctor.config.json", "--format", "json"],
      {
        stdio: ["ignore", output, "inherit"],
      },
    );
  } finally {
    closeSync(output);
  }
  report = JSON.parse(readFileSync(reportPath, "utf8"));
} finally {
  rmSync(directory, { recursive: true, force: true });
}

const diagnostics = report.diagnostics.map(({ rule, location, fingerprint }) => ({
  ruleId: rule,
  file: location.path,
  fingerprint,
}));
const sortKey = ({ ruleId, file, fingerprint }) => `${ruleId}:${file}:${fingerprint}`;
diagnostics.sort((left, right) => sortKey(left).localeCompare(sortKey(right), "en"));

const baseline = {
  version: 2,
  fingerprintScheme: report.fingerprintScheme,
  doctorVersion: report.version,
  diagnostics,
};
writeFileSync("doctor-baseline.json", `${JSON.stringify(baseline, null, 2)}\n`);
