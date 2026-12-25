// Sending a vendor file: only a plain file is ever served, and a read that
// fails ends that one response.
//
// A read stream with no error listener throws its error as an uncaught
// exception, and src/index.js shuts the server down on one. A request for a
// folder under /vendor/ (GET /vendor/fonts, /vendor/whatsnew) used to do
// exactly that: existsSync and statSync both accept a folder, and reading it
// fails with EISDIR. No sign-in is needed for these routes, so one request
// stopped the server and every chat on it.

import { createReadStream, statSync } from 'node:fs';

/** The file's stat when the path is a plain file, null for a folder, a missing path or anything else. */
export function plainFile(path) {
  try {
    const st = statSync(path);
    return st.isFile() ? st : null;
  } catch {
    return null;
  }
}

/** Pipe a file into a response. If the read fails the response is ended; the error goes no further. */
export function sendFile(path, res) {
  return createReadStream(path).on('error', () => { try { res.destroy(); } catch { /* already gone */ } }).pipe(res);
}
