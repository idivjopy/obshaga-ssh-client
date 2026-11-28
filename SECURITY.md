# Security

Obshaga SSH Client is an early-stage desktop SSH/SFTP client. Security updates apply to the latest published version; older versions are not separately maintained.

## Reporting a vulnerability

Do not post passwords, private SSH keys, tokens, exported connections, production hostnames or unredacted logs in public issues. Use GitHub private vulnerability reporting if it is enabled for this repository. Otherwise contact the repository owner through an established private channel before sharing details. No response time commitment is made.

## Local data

- Connection profiles and trusted server fingerprints are stored under `%APPDATA%/SSH Client`.
- Remembered secrets use Electron's Windows-backed encryption. This is not protection against another process running as the same Windows user.
- Connection exports omit passwords but can contain server addresses and usernames.
- SSH host fingerprints require user approval; changed keys are blocked until explicitly handled.
- The renderer is isolated from Node.js and communicates through validated IPC operations.
- File transfer to Explorer uses a temporary local copy. These copies may contain sensitive data and are not automatically removed by the application.
- Unsigned builds may trigger Windows SmartScreen. Verify the source of the download and compare its SHA-256 checksum.

Automated testing uses an isolated loopback SSH/SFTP server and synthetic credentials. Passing these checks does not establish that the application is free of security defects.
