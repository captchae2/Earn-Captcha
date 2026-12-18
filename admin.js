import { auth, db, ADMIN_UID } from './firebase-config.js';
import { onAuthStateChanged, signInWithEmailAndPassword, signOut } from 'https://www.gstatic.com/firebasejs/13.5.1/firebase-auth.js';
import { ref, get, onValue, update, runTransaction, serverTimestamp } from 'https://www.gstatic.com/firebasejs/13.5.1/firebase-database.js';

const $ = id => document.getElementById(id);
const money = n => '$' + (Number(n) || 0).toFixed(2);
const escapeHtml = value => String(value ?? '').replace(/[&<>"']/g, ch => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[ch]));
const statusClass = s => ['approved','paid'].includes(s) ? 'approved' : s === 'rejected' ? 'rejected' : '';
let deposits = {}, withdrawals = {}, users = {}, accounts = {};
let currentAdmin = null;
let listenersStarted = false;

function message(id, value, kind='') {
  const el = $(id); if (!el) return;
  el.textContent = value; el.className = 'msg show' + (kind ? ' ' + kind : '');
}
function setView(view) {
  $('loginView').classList.toggle('hidden', view !== 'login');
  $('deniedView').classList.toggle('hidden', view !== 'denied');
  $('adminView').classList.toggle('hidden', view !== 'admin');
  $('signOut').classList.toggle('hidden', view !== 'admin' && view !== 'denied');
}
function flatten(tree) {
  const rows = [];
  Object.entries(tree || {}).forEach(([uid, requests]) => Object.entries(requests || {}).forEach(([id, data]) => rows.push({ uid, id, ...data })));
  return rows.sort((a,b) => Number(b.createdAt || 0) - Number(a.createdAt || 0));
}
function date(value) {
  const n = Number(value);
  return n ? new Date(n).toLocaleString() : '—';
}
function receiptMarkup(item) {
  return `<button class="btn secondary small" data-action="view-receipt" data-uid="${escapeHtml(item.uid)}" data-id="${escapeHtml(item.id)}">View receipt</button><div class="receipt-content" id="receipt-${escapeHtml(item.uid)}-${escapeHtml(item.id)}"></div>`;
}
async function viewReceipt(uid, id) {
  const target = document.getElementById(`receipt-${uid}-${id}`);
  if (!target) return;
  target.textContent = 'Loading receipt…';
  const snap = await get(ref(db, `depositReceipts/${uid}/${id}`));
  if (!snap.exists()) { target.textContent = 'Receipt file not found.'; return; }
  const item = snap.val();
  if (item.type === 'application/pdf') {
    target.innerHTML = `<a href="${escapeHtml(item.data)}" target="_blank" rel="noopener">Open uploaded PDF receipt</a>`;
  } else {
    target.innerHTML = `<a href="${escapeHtml(item.data)}" target="_blank" rel="noopener"><img src="${escapeHtml(item.data)}" alt="Payment receipt"></a>`;
  }
}
function renderDeposits() {
  const list = flatten(deposits);
  $('pendingDeposits').textContent = list.filter(x => x.status === 'pending').length;
  if (!list.length) { $('depositList').innerHTML = '<div class="empty">No deposit requests yet.</div>'; return; }
  $('depositList').innerHTML = list.map(item => `
    <article class="request">
      <div><h3>${escapeHtml(item.fullName || item.email || 'Member')} · ${money(item.packageUsd)} Package <span class="status ${statusClass(item.status)}">${escapeHtml(item.status || 'pending')}</span></h3>
        <div class="meta">
          <div>Member email<br><b>${escapeHtml(item.email || '—')}</b></div><div>Payment method<br><b>${escapeHtml(item.paymentMethod || '—')}</b></div>
          <div>Amount to pay<br><b>PKR ${Number(item.amountPkr || 0).toLocaleString('en-PK')}</b></div><div>Transaction last 4<br><b>${escapeHtml(item.transactionLast4 || '—')}</b></div>
          <div>Package reward<br><b>${escapeHtml(item.rewardPerCaptcha || 0)} per captcha</b></div><div>Daily limit<br><b>${Number(item.dailyCaptchaLimit || 0).toLocaleString()} captchas</b></div>
          <div>Created<br><b>${escapeHtml(date(item.createdAt))}</b></div><div>Request ID<br><b>${escapeHtml(item.id)}</b></div>
        </div>
        <div class="actions">${item.status === 'pending' ? `<button class="btn small" data-action="approve-deposit" data-uid="${escapeHtml(item.uid)}" data-id="${escapeHtml(item.id)}">Approve & activate</button><button class="btn danger small" data-action="reject-deposit" data-uid="${escapeHtml(item.uid)}" data-id="${escapeHtml(item.id)}">Reject</button>` : ''}</div>
      </div>
      <div class="receipt">${receiptMarkup(item)}</div>
    </article>`).join('');
}
function renderWithdrawals() {
  const list = flatten(withdrawals);
  $('pendingWithdrawals').textContent = list.filter(x => x.status === 'pending').length;
  if (!list.length) { $('withdrawalList').innerHTML = '<div class="empty">No withdrawal requests yet.</div>'; return; }
  $('withdrawalList').innerHTML = list.map(item => `
    <article class="request"><div><h3>${escapeHtml(item.email || item.uid)} · ${money(item.amountUsd)} <span class="status ${statusClass(item.status)}">${escapeHtml(item.status || 'pending')}</span></h3>
      <div class="meta"><div>Member UID<br><b>${escapeHtml(item.uid)}</b></div><div>Method<br><b>${escapeHtml(item.payoutMethod)}</b></div><div>Account holder<br><b>${escapeHtml(item.accountName)}</b></div><div>Account / wallet<br><b>${escapeHtml(item.accountNumber)}</b></div><div>Bank<br><b>${escapeHtml(item.bankName || '—')}</b></div><div>Created<br><b>${escapeHtml(date(item.createdAt))}</b></div></div>
      <div class="actions">${item.status === 'pending' ? `<button class="btn small" data-action="pay-withdrawal" data-uid="${escapeHtml(item.uid)}" data-id="${escapeHtml(item.id)}">Mark paid</button><button class="btn danger small" data-action="reject-withdrawal" data-uid="${escapeHtml(item.uid)}" data-id="${escapeHtml(item.id)}">Reject</button>` : ''}</div>
    </div><div class="notice">Verify the member's balance and send the payout manually before using “Mark paid”.</div></article>`).join('');
}
function renderMembers() {
  const rows = Object.entries(users || {});
  $('totalMembers').textContent = rows.length;
  if (!rows.length) { $('memberRows').innerHTML = '<tr><td colspan="5">No members found.</td></tr>'; return; }
  $('memberRows').innerHTML = rows.map(([uid, u]) => {
    const a = accounts[uid] || {};
    return `<tr><td><strong>${escapeHtml(u.fullName || u.username || 'Member')}</strong></td><td>${escapeHtml(u.email || '')}</td><td>${escapeHtml(uid)}</td><td>${money(a.availableBalance)}</td><td>${escapeHtml(a.premiumTier || 'Free')}</td></tr>`;
  }).join('');
}
function renderAll() { renderDeposits(); renderWithdrawals(); renderMembers(); }
function startListeners() {
  if (listenersStarted) return;
  listenersStarted = true;
  onValue(ref(db, 'depositRequests'), snap => { deposits = snap.exists() ? snap.val() : {}; renderAll(); }, err => console.error(err));
  onValue(ref(db, 'withdrawalRequests'), snap => { withdrawals = snap.exists() ? snap.val() : {}; renderAll(); }, err => console.error(err));
  onValue(ref(db, 'users'), snap => { users = snap.exists() ? snap.val() : {}; renderAll(); }, err => console.error(err));
  onValue(ref(db, 'accounts'), snap => { accounts = snap.exists() ? snap.val() : {}; renderAll(); }, err => console.error(err));
}
async function approveDeposit(uid, id) {
  const requestRef = ref(db, `depositRequests/${uid}/${id}`);
  const requestSnap = await get(requestRef);
  if (!requestSnap.exists() || requestSnap.val().status !== 'pending') throw new Error('This request is no longer pending. Refresh the list.');
  const item = requestSnap.val();
  const receiptSnap = await get(ref(db, `depositReceipts/${uid}/${id}`));
  if (!receiptSnap.exists()) throw new Error('The receipt image or PDF is missing. Do not approve this deposit.');
  const reward = Number(item.rewardPerCaptcha);
  const daily = Number(item.dailyCaptchaLimit);
  const allowed = {3:[0.01,100],10:[0.01,200],20:[0.01,900],40:[0.02,900],80:[0.04,900],160:[0.08,900],320:[0.20,300],640:[0.40,300]};
  const plan = allowed[Number(item.packageUsd)];
  if (!plan || reward !== plan[0] || daily !== plan[1]) throw new Error('Package terms do not match the configured package list.');
  const accountRef = ref(db, `accounts/${uid}`);
  const now = Date.now();
  const result = await runTransaction(accountRef, current => {
    if (!current) return;
    const processed = current.processedDepositIds || {};
    if (processed[id]) return current;
    return {
      ...current,
      premiumTier: `$${Number(item.packageUsd)}`,
      premiumExpiresAt: Math.max(now, Number(current.premiumExpiresAt || 0)) + 30 * 24 * 60 * 60 * 1000,
      dailyCaptchaLimit: daily,
      captchaReward: reward,
      totalDeposited: Number((Number(current.totalDeposited || 0) + Number(item.packageUsd)).toFixed(2)),
      processedDepositIds: { ...processed, [id]: true }
    };
  });
  if (!result.committed && !result.snapshot?.child('processedDepositIds').child(id).exists()) throw new Error('Could not activate the package. Check the member account.');
  await update(requestRef, { status: 'approved', reviewedAt: serverTimestamp(), reviewedBy: currentAdmin.uid });
  alert('Deposit approved and package activated.');
}
async function rejectDeposit(uid, id) {
  const requestRef = ref(db, `depositRequests/${uid}/${id}`);
  const snap = await get(requestRef);
  if (!snap.exists() || snap.val().status !== 'pending') throw new Error('This request is no longer pending.');
  await update(requestRef, { status:'rejected', reviewedAt:serverTimestamp(), reviewedBy:currentAdmin.uid });
  alert('Deposit request rejected.');
}
async function payWithdrawal(uid, id) {
  const requestRef = ref(db, `withdrawalRequests/${uid}/${id}`);
  const snap = await get(requestRef);
  if (!snap.exists() || snap.val().status !== 'pending') throw new Error('This request is no longer pending.');
  const item = snap.val();
  if (!confirm(`Confirm that you have already sent ${money(item.amountUsd)} to this user's ${item.payoutMethod} account. Only then continue.`)) return;
  const accountRef = ref(db, `accounts/${uid}`);
  const result = await runTransaction(accountRef, current => {
    if (!current) return;
    const processed = current.processedWithdrawalIds || {};
    if (processed[id]) return current;
    const balance = Number(current.availableBalance || 0);
    if (balance < Number(item.amountUsd)) return;
    return {
      ...current,
      availableBalance: Number((balance - Number(item.amountUsd)).toFixed(6)),
      totalWithdrawn: Number((Number(current.totalWithdrawn || 0) + Number(item.amountUsd)).toFixed(2)),
      processedWithdrawalIds: { ...processed, [id]: true }
    };
  });
  if (!result.committed && !result.snapshot?.child('processedWithdrawalIds').child(id).exists()) throw new Error('The balance was insufficient or could not be updated.');
  await update(requestRef, { status:'paid', paidAt:serverTimestamp(), reviewedBy:currentAdmin.uid });
  alert('Withdrawal marked as paid and balance deducted.');
}
async function rejectWithdrawal(uid, id) {
  const requestRef = ref(db, `withdrawalRequests/${uid}/${id}`);
  const snap = await get(requestRef);
  if (!snap.exists() || snap.val().status !== 'pending') throw new Error('This request is no longer pending.');
  await update(requestRef, { status:'rejected', reviewedAt:serverTimestamp(), reviewedBy:currentAdmin.uid });
  alert('Withdrawal request rejected.');
}

document.getElementById('adminLogin').addEventListener('submit', async event => {
  event.preventDefault();
  const button = event.currentTarget.querySelector('button[type="submit"]'); button.disabled = true;
  message('loginMessage', 'Signing in…');
  try { await signInWithEmailAndPassword(auth, $('adminEmail').value.trim(), $('adminPassword').value); }
  catch (error) { message('loginMessage', error.message || 'Sign-in failed.', 'error'); button.disabled = false; }
});
$('signOut').addEventListener('click', () => signOut(auth));
$('deniedSignOut').addEventListener('click', () => signOut(auth));
$('refreshData').addEventListener('click', async () => {
  try {
    const [d,w,u,a] = await Promise.all([get(ref(db,'depositRequests')),get(ref(db,'withdrawalRequests')),get(ref(db,'users')),get(ref(db,'accounts'))]);
    deposits=d.val()||{}; withdrawals=w.val()||{}; users=u.val()||{}; accounts=a.val()||{}; renderAll();
  } catch (e) { alert(e.message || 'Could not refresh data.'); }
});
document.querySelectorAll('[data-tab]').forEach(button => button.addEventListener('click', () => {
  document.querySelectorAll('[data-tab]').forEach(x => x.classList.toggle('active', x === button));
  ['deposits','withdrawals','members'].forEach(name => $(name+'Section').classList.toggle('hidden', name !== button.dataset.tab));
}));
document.addEventListener('click', async event => {
  const button = event.target.closest('[data-action]'); if (!button) return;
  const { action, uid, id } = button.dataset;
  if (action === 'view-receipt') {
    button.disabled = true;
    try { await viewReceipt(uid,id); } catch (error) { alert(error.message || 'Could not load receipt.'); }
    finally { button.disabled = false; }
    return;
  }
  if (!confirm('Are you sure you want to continue?')) return;
  button.disabled = true;
  try {
    if (action === 'approve-deposit') await approveDeposit(uid,id);
    if (action === 'reject-deposit') await rejectDeposit(uid,id);
    if (action === 'pay-withdrawal') await payWithdrawal(uid,id);
    if (action === 'reject-withdrawal') await rejectWithdrawal(uid,id);
  } catch (error) { alert(error.message || 'Action failed.'); }
  finally { button.disabled = false; }
});

onAuthStateChanged(auth, user => {
  currentAdmin = user;
  if (!user) { listenersStarted = false; setView('login'); return; }
  if (ADMIN_UID === 'PASTE_ADMIN_UID_HERE' || user.uid !== ADMIN_UID) { setView('denied'); return; }
  setView('admin'); startListeners();
});
