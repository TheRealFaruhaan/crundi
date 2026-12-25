(async () => {
  // The parked chat, read as it is (Peek), its edit opened to show the diff, and over the whole
  // screen. Nothing resumes: no Claude starts.
  // A parked pane has no Full screen button (only a live one does), so the pane is given the two
  // classes the page's own setPaneFull() gives a live chat: the same full-screen chat styles apply.
  const id = '__CHAT_ID__';
  const peek = document.querySelector('[data-action="pane-peek"][data-tid="' + id + '"]');
  if (!peek) return 'no Peek button for the seeded chat';
  const cell = peek.closest('.term-cell');
  if (!cell) return 'the seeded chat is not in a workbench pane';
  peek.click();
  let edit = null;
  for (let i = 0; i < 80 && !edit; i++) {
    await new Promise((r) => setTimeout(r, 100));
    edit = [...cell.querySelectorAll('.cc-tool')].find((t) => { const n = t.querySelector('.cc-tool-name'); return n && n.textContent === 'Edit'; });
  }
  if (!edit) return 'the seeded transcript did not show its Edit step';
  if (edit.classList.contains('cc-collapsed')) edit.querySelector('.cc-tool-head').click();
  cell.classList.add('pane-full');
  document.body.classList.add('has-pane-full');
  return 'ok';
})()
