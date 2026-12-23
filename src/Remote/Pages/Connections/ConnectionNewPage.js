/* The form of a new connection changes in place when the kind changes (decision 18): only the group of the chosen kind shows, and the port field names the usual port of the kind.
 * Fields of a group that is out of sight are disabled, so they are not sent. Without this script the page works: every group shows, its heading names its kind, and the server checks by kind (PAGE-01). */
const PORTS = { rdp: '3389', vnc: '5900', ssh: '22' };
const apply = (form) => {
  const port = form.querySelector('input[name="port"]');
  const chosen = form.querySelector('input[name="kind"]:checked'), kind = chosen ? chosen.value : 'rdp';
  for (const g of form.querySelectorAll('.kind-group')) {
    const off = !g.dataset.kind.split(' ').includes(kind);
    g.hidden = off;
    for (const f of g.querySelectorAll('input, select, textarea')) f.disabled = off;
  }
  if (port) port.placeholder = PORTS[kind] || '';
};
// on the document: the form may also come later, as the dialog the start page's "+" opens
document.addEventListener('change', (e) => { if (e.target?.name === 'kind' && e.target.closest('#conn-new')) apply(e.target.closest('#conn-new')); });
const seen = new WeakSet();
const look = () => { const form = document.getElementById('conn-new'); if (form && !seen.has(form)) { seen.add(form); apply(form); } };
look();
new MutationObserver(look).observe(document.body, { childList: true, subtree: true });
