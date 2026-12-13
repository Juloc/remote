/* The form of a new connection changes in place when the kind changes (decision 18): only the group of the chosen kind shows, and the port field names the usual port of the kind.
 * Fields of a group that is out of sight are disabled, so they are not sent. Without this script the page works: every group shows, its heading names its kind, and the server checks by kind (PAGE-01). */
import { wireFolderPick } from './form-pick.js';
const PORTS = { rdp: '3389', vnc: '5900', ssh: '22' };
const form = document.getElementById('conn-new');
wireFolderPick(form);
if (form) {
  const port = form.querySelector('input[name="port"]');
  const groups = [...form.querySelectorAll('.kind-group')];
  const chosen = () => { const r = form.querySelector('input[name="kind"]:checked'); return r ? r.value : 'rdp'; };
  const apply = () => {
    const kind = chosen();
    for (const g of groups) {
      const off = !g.dataset.kind.split(' ').includes(kind);
      g.hidden = off;
      for (const f of g.querySelectorAll('input, select, textarea')) f.disabled = off;
    }
    if (port) port.placeholder = PORTS[kind] || '';
  };
  form.addEventListener('change', (e) => { if (e.target && e.target.name === 'kind') apply(); });
  apply();
}
