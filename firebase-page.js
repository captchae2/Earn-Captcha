import { auth, db } from './firebase-config.js';
import {
  onAuthStateChanged, createUserWithEmailAndPassword, signInWithEmailAndPassword,
  updateProfile, signOut
} from 'https://www.gstatic.com/firebasejs/13.5.1/firebase-auth.js';
import {
  ref as dbRef, get, set, update, push, onValue, serverTimestamp
} from 'https://www.gstatic.com/firebasejs/13.5.1/firebase-database.js';

const page = (location.pathname.split('/').pop() || 'index.html').toLowerCase();
const publicPages = new Set(['index.html', 'login.html', 'register.html']);
const protectedPages = new Set(['dashboard.html','earn.html','premium.html','deposit.html','payment.html','withdrawal.html','referral.html','profile.html']);
let currentUser = null;
let currentProfile = {};
let liveProfilePart = {};
let liveAccountPart = {};
let protectedInitUid = null;

const money = value => '$' + (Number(value) || 0).toFixed(3);
const text = (id, value) => { const el = document.getElementById(id); if (el) el.textContent = value; };
const showToast = message => {
  const el = document.getElementById('toast');
  if (!el) return;
  el.textContent = message;
  el.classList.add('show');
  window.setTimeout(() => el.classList.remove('show'), 3600);
};
const showFormMessage = (id, message, success = false) => {
  const el = document.getElementById(id);
  if (!el) return;
  el.textContent = message;
  el.style.display = 'block';
  if (success) el.dataset.state = 'success'; else delete el.dataset.state;
};
const friendlyError = error => {
  const messages = {
    'auth/email-already-in-use': 'This email address is already registered. Please log in instead.',
    'auth/invalid-email': 'Please enter a valid email address.',
    'auth/weak-password': 'Please choose a stronger password (at least 6 characters).',
    'auth/invalid-credential': 'Email or password is incorrect.',
    'auth/user-disabled': 'This account has been disabled. Contact support.',
    'auth/too-many-requests': 'Too many attempts. Please try again later.',
    'database/permission-denied': 'Realtime Database denied this action. Check database.rules.json and admin UID setup.'
  };
  return messages[error?.code] || error?.message || 'Something went wrong. Please try again.';
};
const randomCode = () => {
  const chars = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  const bytes = new Uint8Array(8);
  crypto.getRandomValues(bytes);
  return Array.from(bytes, b => chars[b % chars.length]).join('');
};
const makeUsername = user => {
  const base = (user.email || 'member').split('@')[0].toLowerCase().replace(/[^a-z0-9_]/g,'').slice(0,18) || 'member';
  return `${base}_${user.uid.slice(0,4).toLowerCase()}`;
};
const todayKey = () => new Intl.DateTimeFormat('en-CA', { timeZone:'Asia/Karachi', year:'numeric', month:'2-digit', day:'2-digit' }).format(new Date());

async function createReferralCode(uid) {
  for (let i = 0; i < 5; i++) {
    const code = randomCode();
    const codeRef = dbRef(db, `referralCodes/${code}`);
    const existing = await get(codeRef);
    if (!existing.exists()) {
      await set(codeRef, { uid, createdAt: Date.now() });
      return code;
    }
  }
  throw new Error('Could not create a unique referral code. Please try again.');
}

async function ensureProfile(user, referredBy = '') {
  const userRef = dbRef(db, `users/${user.uid}`);
  const accountRef = dbRef(db, `accounts/${user.uid}`);
  const [userSnap, accountSnap] = await Promise.all([get(userRef), get(accountRef)]);
  let profile = userSnap.exists() ? userSnap.val() : null;
  if (!profile) {
    const referralCode = await createReferralCode(user.uid);
    const fullName = user.displayName || (user.email || '').split('@')[0] || 'Earn Captcha Member';
    profile = {
      uid: user.uid,
      fullName,
      username: makeUsername(user),
      email: user.email || '',
      phone: '',
      country: 'Pakistan',
      referralCode,
      createdAt: Date.now()
    };
    await set(userRef, profile);
  } else if (!profile.referralCode) {
    const referralCode = await createReferralCode(user.uid);
    await update(userRef, { referralCode });
    profile.referralCode = referralCode;
  }
  if (!accountSnap.exists()) {
    await set(accountRef, {
      availableBalance: 0,
      todayEarnings: 0,
      yesterdayEarnings: 0,
      totalReferralEarnings: 0,
      totalDeposited: 0,
      totalWithdrawn: 0,
      dailyCompleted: 0,
      captchaDayKey: '',
      premiumTier: 'Free',
      premiumExpiresAt: 0,
      dailyCaptchaLimit: 100,
      captchaReward: 0.001,
      createdAt: Date.now()
    });
  }
  const referral = String(referredBy || '').trim().toUpperCase();
  if (referral && referral !== profile.referralCode) {
    const attributionRef = dbRef(db, `referralAttributions/${user.uid}`);
    const attributionSnap = await get(attributionRef);
    if (!attributionSnap.exists()) {
      const codeSnap = await get(dbRef(db, `referralCodes/${referral}`));
      const referrerUid = codeSnap.exists() ? codeSnap.val().uid : '';
      if (referrerUid && referrerUid !== user.uid) {
        await set(attributionRef, { uid: user.uid, referrerUid, referralCode: referral, status: 'pending-review', createdAt: Date.now() });
      }
    }
  }
  return { ...profile, ...(accountSnap.exists() ? accountSnap.val() : {}) };
}

function requireSignedIn(user) {
  if (protectedPages.has(page) && !user) {
    const returnTo = `${location.pathname.split('/').pop()}${location.search}`;
    location.replace(`login.html?return=${encodeURIComponent(returnTo)}`);
    return false;
  }
  return true;
}
function safeReturnPath() {
  const candidate = new URLSearchParams(location.search).get('return') || 'dashboard.html';
  if (/^(dashboard|earn|premium|deposit|payment|withdrawal|referral|profile)\.html(?:\?.*)?$/i.test(candidate)) return candidate;
  return 'dashboard.html';
}

const navTargets = { Dashboard:'dashboard.html', Earn:'earn.html', Premium:'premium.html', Referral:'referral.html', Withdrawal:'withdrawal.html', 'My Profile':'profile.html' };
document.addEventListener('click', event => {
  const anchor = event.target.closest('a');
  if (!anchor) return;
  if (anchor.id === 'signOut') {
    event.preventDefault(); event.stopImmediatePropagation();
    signOut(auth).then(() => location.replace('login.html')).catch(error => showToast(friendlyError(error)));
    return;
  }
  if (anchor.hasAttribute('data-nav')) {
    const label = anchor.dataset.nav;
    if (navTargets[label]) { event.preventDefault(); event.stopImmediatePropagation(); location.href = navTargets[label]; }
  }
  if (page === 'index.html' && anchor.getAttribute('href') === '#login') {
    event.preventDefault(); event.stopImmediatePropagation(); location.href = 'login.html';
  }
}, true);

async function handleRegister() {
  const form = document.getElementById('registerForm');
  if (!form) return;
  const password = document.getElementById('password');
  const confirm = document.getElementById('confirmPassword');
  password?.addEventListener('input', () => confirm?.setCustomValidity(''));
  confirm?.addEventListener('input', () => confirm?.setCustomValidity(''));
  form.addEventListener('submit', async event => {
    event.preventDefault(); event.stopImmediatePropagation();
    if (!form.reportValidity()) return;
    if (password.value !== confirm.value) { confirm.setCustomValidity('Passwords do not match.'); confirm.reportValidity(); return; }
    const fullName = document.getElementById('fullName').value.trim();
    const email = document.getElementById('email').value.trim();
    const button = form.querySelector('button[type="submit"]');
    if (button) button.disabled = true;
    showFormMessage('formMessage', 'Creating your secure account…');
    try {
      const credential = await createUserWithEmailAndPassword(auth, email, password.value);
      await updateProfile(credential.user, { displayName: fullName });
      const rawReferralCode = (new URLSearchParams(location.search).get('ref') || '').trim().toUpperCase();
      await ensureProfile(credential.user, /^[A-Z2-9]{8}$/.test(rawReferralCode) ? rawReferralCode : '');
      showFormMessage('formMessage', 'Account created successfully. Opening your dashboard…', true);
      location.replace('dashboard.html');
    } catch (error) {
      showFormMessage('formMessage', friendlyError(error));
      if (button) button.disabled = false;
    }
  }, true);
}
async function handleLogin() {
  const form = document.getElementById('loginForm');
  if (!form) return;
  form.addEventListener('submit', async event => {
    event.preventDefault(); event.stopImmediatePropagation();
    if (!form.reportValidity()) return;
    const email = document.getElementById('email').value.trim();
    const password = document.getElementById('password').value;
    const button = form.querySelector('button[type="submit"]');
    if (button) button.disabled = true;
    showFormMessage('formMessage', 'Signing in securely…');
    try {
      const credential = await signInWithEmailAndPassword(auth, email, password);
      await ensureProfile(credential.user);
      showFormMessage('formMessage', 'Login successful. Opening your dashboard…', true);
      location.replace(safeReturnPath());
    } catch (error) {
      showFormMessage('formMessage', friendlyError(error));
      if (button) button.disabled = false;
    }
  }, true);
}
async function initializePublicPage() {
  if (page === 'login.html') await handleLogin();
  if (page === 'register.html') await handleRegister();
  if (page === 'index.html') {
    const form = document.getElementById('demoForm');
    if (form) form.addEventListener('submit', async event => {
      event.preventDefault(); event.stopImmediatePropagation();
      const email = document.getElementById('email').value.trim().toLowerCase();
      if (!form.reportValidity()) return;
      try {
        const item = push(dbRef(db, 'newsletterSubscribers'));
        await set(item, { email, createdAt: serverTimestamp(), source: 'landing-page' });
        showFormMessage('formMessage', 'Thanks for subscribing. You are on the update list.', true);
        form.reset();
      } catch (error) { showFormMessage('formMessage', friendlyError(error)); }
    }, true);
  }
}

function setDashboardValues(profile) {
  if (!profile) return;
  const name = profile.fullName || profile.username || 'Earn Captcha Member';
  const nameEl = document.querySelector('.user-name');
  if (nameEl) nameEl.textContent = name;
  const cards = document.querySelectorAll('.stats-grid .stat-card');
  const values = [money(profile.todayEarnings), money(profile.yesterdayEarnings), money(profile.totalReferralEarnings), money(profile.availableBalance), profile.premiumTier || 'Free'];
  cards.forEach((card, index) => { const value = card.querySelector('.stat-value'); if (value && values[index] !== undefined) value.textContent = values[index]; });
  const totalDeposited = document.querySelector('.deposit-card .deposit-value');
  if (totalDeposited) totalDeposited.textContent = money(profile.totalDeposited);
}
function renderLiveData() {
  currentProfile = { ...liveProfilePart, ...liveAccountPart };
  if (page === 'dashboard.html') setDashboardValues(currentProfile);
  if (page === 'premium.html') {
    const balance = document.querySelector('.balance-card strong');
    if (balance) balance.textContent = money(currentProfile.availableBalance);
  }
  if (page === 'profile.html') {
    const name = currentProfile.fullName || currentUser?.displayName || 'Earn Captcha Member';
    text('profileDisplayName', name);
    text('profileDisplayUsername', '@' + (currentProfile.username || (currentUser ? makeUsername(currentUser) : 'member')));
    text('profileAvatar', name.split(/\s+/).filter(Boolean).slice(0,2).map(part => part[0].toUpperCase()).join('') || 'EC');
    text('overviewPhone', currentProfile.phone || 'Not added');
    text('overviewCountry', currentProfile.country || 'Pakistan');
  }
  if (page === 'withdrawal.html') {
    const balance = Number(currentProfile.availableBalance) || 0;
    document.querySelectorAll('.balance-summary .amount').forEach(el => el.textContent = money(balance));
    const amountInput = document.getElementById('withdrawAmount');
    if (amountInput) amountInput.max = String(balance);
  }
}
function attachLiveListeners(user) {
  onValue(dbRef(db, `users/${user.uid}`), snap => { liveProfilePart = snap.exists() ? snap.val() : {}; renderLiveData(); }, error => showToast(friendlyError(error)));
  onValue(dbRef(db, `accounts/${user.uid}`), snap => { liveAccountPart = snap.exists() ? snap.val() : {}; renderLiveData(); }, error => showToast(friendlyError(error)));
}
async function loadReferralStats(user) {
  const snap = await get(dbRef(db, `referralStats/${user.uid}`));
  return snap.exists() ? snap.val() : { level1Count: 0, level2Count: 0 };
}
async function initializeProtectedPage(user) {
  if (protectedInitUid === user.uid) return;
  protectedInitUid = user.uid;
  try {
    currentProfile = await ensureProfile(user);
    const [profileSnap, accountSnap] = await Promise.all([get(dbRef(db, `users/${user.uid}`)), get(dbRef(db, `accounts/${user.uid}`))]);
    liveProfilePart = profileSnap.exists() ? profileSnap.val() : {};
    liveAccountPart = accountSnap.exists() ? accountSnap.val() : {};
    currentProfile = { ...liveProfilePart, ...liveAccountPart };
    attachLiveListeners(user);
    renderLiveData();
    if (page === 'earn.html') await setupEarn(user, currentProfile);
    if (page === 'deposit.html') setupDeposit();
    if (page === 'payment.html') setupPayment(user);
    if (page === 'withdrawal.html') setupWithdrawal(user, currentProfile);
    if (page === 'referral.html') await setupReferral(user, currentProfile);
    if (page === 'profile.html') setupProfile(user, currentProfile);
  } catch (error) {
    protectedInitUid = null;
    throw error;
  }
}
function setupDeposit() {
  const form = document.getElementById('depositForm');
  if (!form) return;
  form.addEventListener('submit', event => {
    event.preventDefault(); event.stopImmediatePropagation();
    const packageChoice = form.querySelector('input[name="package"]:checked');
    const method = form.querySelector('input[name="method"]:checked');
    if (!packageChoice || !method) { document.getElementById('formError')?.classList.add('show'); return; }
    const url = new URL('payment.html', location.href);
    url.searchParams.set('package', packageChoice.value);
    url.searchParams.set('method', method.value);
    location.href = url.href;
  }, true);
}
function readReceiptAsDataUrl(file) {
  return new Promise((resolve, reject) => {
    const finish = dataUrl => {
      if (dataUrl.length > 450000) return reject(new Error('Receipt is too large for the free database upload. Please use a clear image under 250 KB.'));
      resolve(dataUrl);
    };
    if (file.type === 'application/pdf') {
      if (file.size > 250000) return reject(new Error('Please upload a PDF under 250 KB, or use a compressed image.'));
      const reader = new FileReader();
      reader.onload = () => finish(String(reader.result || ''));
      reader.onerror = () => reject(new Error('Could not read the selected receipt.'));
      reader.readAsDataURL(file);
      return;
    }
    if (!file.type.startsWith('image/')) return reject(new Error('Upload a JPG, PNG, WebP image or a small PDF receipt.'));
    const reader = new FileReader();
    reader.onload = () => {
      const image = new Image();
      image.onload = () => {
        const maxSide = 1100;
        const ratio = Math.min(1, maxSide / Math.max(image.width, image.height));
        const canvas = document.createElement('canvas');
        canvas.width = Math.max(1, Math.round(image.width * ratio));
        canvas.height = Math.max(1, Math.round(image.height * ratio));
        const context = canvas.getContext('2d');
        context.drawImage(image, 0, 0, canvas.width, canvas.height);
        let quality = 0.78;
        let dataUrl = canvas.toDataURL('image/jpeg', quality);
        while (dataUrl.length > 450000 && quality > 0.38) {
          quality -= 0.08;
          dataUrl = canvas.toDataURL('image/jpeg', quality);
        }
        if (dataUrl.length > 450000) return reject(new Error('Receipt is still too large. Please crop it and upload again.'));
        finish(dataUrl);
      };
      image.onerror = () => reject(new Error('Could not open this image. Please select another receipt.'));
      image.src = String(reader.result || '');
    };
    reader.onerror = () => reject(new Error('Could not read the selected receipt.'));
    reader.readAsDataURL(file);
  });
}
function setupPayment(user) {
  const form = document.getElementById('paymentProofForm');
  if (!form) return;
  const message = document.getElementById('proofMessage');
  const fileInput = document.getElementById('receiptFile');
  const last4Input = document.getElementById('transactionLast4');
  const say = (msg, ok = false) => { if (message) { message.textContent = msg; message.className = 'proof-message show' + (ok ? ' success' : ''); } };
  form.addEventListener('submit', async event => {
    event.preventDefault(); event.stopImmediatePropagation();
    const file = fileInput?.files?.[0];
    const last4 = (last4Input?.value || '').trim();
    const params = new URLSearchParams(location.search);
    const packageUsd = Number(params.get('package'));
    const method = params.get('method');
    const plans = { 3:{reward:0.01,daily:100},10:{reward:0.01,daily:200},20:{reward:0.01,daily:900},40:{reward:0.02,daily:900},80:{reward:0.04,daily:900},160:{reward:0.08,daily:900},320:{reward:0.20,daily:300},640:{reward:0.40,daily:300} };
    if (!file || !/^[0-9]{4}$/.test(last4) || !plans[packageUsd] || !['easypaisa','jazzcash','bank'].includes(method)) { say('Select a valid package, upload a receipt and enter exactly 4 transaction digits.'); return; }
    const submit = form.querySelector('button[type="submit"]');
    if (submit) submit.disabled = true;
    say('Preparing a compressed receipt for the free Realtime Database…');
    try {
      const receiptData = await readReceiptAsDataUrl(file);
      const requestRef = push(dbRef(db, `depositRequests/${user.uid}`));
      const requestId = requestRef.key;
      const receiptPath = `depositReceipts/${user.uid}/${requestId}`;
      const receiptType = file.type === 'application/pdf' ? 'application/pdf' : 'image/jpeg';
      const multiPathUpdate = {};
      multiPathUpdate[`depositRequests/${user.uid}/${requestId}`] = {
        uid: user.uid,
        email: user.email || '',
        fullName: user.displayName || currentProfile.fullName || '',
        packageUsd,
        amountPkr: packageUsd * 300,
        paymentMethod: method,
        transactionLast4: last4,
        receiptPath,
        receiptType,
        rewardPerCaptcha: plans[packageUsd].reward,
        dailyCaptchaLimit: plans[packageUsd].daily,
        validDays: 30,
        status: 'pending',
        createdAt: Date.now()
      };
      multiPathUpdate[receiptPath] = {
        uid: user.uid,
        data: receiptData,
        type: receiptType,
        fileName: file.name.slice(0,100),
        createdAt: Date.now()
      };
      await update(dbRef(db), multiPathUpdate);
      say(`Your payment request has been sent to the administrator. Request ID: ${requestId}. Package activation will happen only after the payment is checked.`, true);
      form.reset();
    } catch (error) { say(friendlyError(error)); }
    finally { if (submit) submit.disabled = false; }
  }, true);
}
function setupWithdrawal(user, profile) {
  const form = document.getElementById('withdrawalForm');
  if (!form) return;
  const amountInput = document.getElementById('withdrawAmount');
  const error = document.getElementById('withdrawError');
  const result = document.getElementById('withdrawResult');
  const fail = msg => { if(error){error.textContent=msg;error.classList.add('show');} };
  form.addEventListener('submit', async event => {
    event.preventDefault(); event.stopImmediatePropagation();
    const amount = Number(amountInput?.value);
    const method = form.querySelector('input[name="payoutMethod"]:checked')?.value;
    const accountName = document.getElementById('accountName')?.value.trim();
    const accountNumber = document.getElementById('accountNumber')?.value.trim();
    const bankName = document.getElementById('bankName')?.value.trim() || '';
    const balance = Number(liveAccountPart?.availableBalance ?? profile.availableBalance) || 0;
    if (error) error.classList.remove('show');
    if (result) result.classList.remove('show');
    if (!Number.isFinite(amount) || amount <= 0) return fail('Enter a withdrawal amount greater than zero.');
    if (amount > balance) return fail('Your requested amount is greater than the available balance.');
    if (!method || !accountName || !accountNumber) return fail('Complete all required payout details.');
    if (method === 'Bank Account' && !bankName) return fail('Enter your bank name.');
    const submit = form.querySelector('button[type="submit"]');
    if (submit) submit.disabled = true;
    try {
      const req = push(dbRef(db, `withdrawalRequests/${user.uid}`));
      await set(req, { uid:user.uid, email:user.email || '', amountUsd:Number(amount.toFixed(2)), payoutMethod:method, accountName, accountNumber, bankName, status:'pending', createdAt:serverTimestamp() });
      if (result) {
        const resultText = document.getElementById('withdrawResultText');
        if (resultText) resultText.textContent = `Your withdrawal request ${req.key} has been sent for administrator review. Your balance is not deducted until the administrator confirms the transfer.`;
        result.classList.add('show');
      }
      form.reset(); showToast('Withdrawal request submitted for review.');
    } catch (err) { fail(friendlyError(err)); }
    finally { if (submit) submit.disabled = false; }
  }, true);
}
async function setupReferral(user, profile) {
  const code = profile.referralCode || 'PENDING';
  text('refCode', code);
  const label = document.getElementById('yourReferralCode');
  if (label) label.textContent = 'Your referral code';
  const linkInput = document.getElementById('referralLink');
  if (linkInput) linkInput.value = new URL(`register.html?ref=${encodeURIComponent(code)}`, location.href).href;
  const renderStats = stats => {
    text('levelOneCount', String(stats?.level1Count || 0));
    text('levelTwoCount', String(stats?.level2Count || 0));
    text('totalReferralEarnings', money(liveAccountPart?.totalReferralEarnings));
  };
  const statsRef = dbRef(db, `referralStats/${user.uid}`);
  const initialStats = await get(statsRef);
  renderStats(initialStats.exists() ? initialStats.val() : {});
  onValue(statsRef, snap => renderStats(snap.exists() ? snap.val() : {}), error => showToast(friendlyError(error)));
  const copyButton = document.getElementById('copyReferralLink');
  if (copyButton && linkInput) copyButton.addEventListener('click', async event => {
    event.preventDefault(); event.stopImmediatePropagation();
    try { await navigator.clipboard.writeText(linkInput.value); copyButton.textContent='Copied!'; showToast('Referral link copied.'); setTimeout(()=>copyButton.textContent='Copy Link',1800); }
    catch (_) { linkInput.focus(); linkInput.select(); showToast('Select and copy the referral link.'); }
  }, true);
}
function setupProfile(user, profile) {
  const form = document.getElementById('profileForm');
  if (!form) return;
  const setValue = (id, value) => { const el=document.getElementById(id); if(el) el.value=value || ''; };
  const fill = p => {
    setValue('fullName', p.fullName || user.displayName || '');
    setValue('username', p.username || makeUsername(user));
    setValue('email', user.email || p.email || '');
    setValue('phone', p.phone || '');
    setValue('country', p.country || 'Pakistan');
    const name = p.fullName || user.displayName || 'Earn Captcha Member';
    text('profileDisplayName', name);
    text('profileDisplayUsername', '@' + (p.username || makeUsername(user)));
    text('profileAvatar', name.split(/\s+/).filter(Boolean).slice(0,2).map(part => part[0].toUpperCase()).join('') || 'EC');
    text('overviewUsername', p.username || makeUsername(user));
    text('overviewEmail', user.email || 'Not added');
    text('overviewPhone', p.phone || 'Not added');
    text('overviewCountry', p.country || 'Pakistan');
  };
  fill(profile);
  form.addEventListener('submit', async event => {
    event.preventDefault(); event.stopImmediatePropagation();
    if (!form.reportValidity()) return;
    const fullName = document.getElementById('fullName').value.trim();
    const phone = document.getElementById('phone').value.trim();
    const country = document.getElementById('country').value;
    const submit = form.querySelector('button[type="submit"]');
    if (submit) submit.disabled = true;
    try {
      await update(dbRef(db, `users/${user.uid}`), { fullName, phone, country, updatedAt: serverTimestamp() });
      await updateProfile(user, { displayName: fullName });
      fill({ ...currentProfile, fullName, phone, country });
      showToast('Profile changes saved to Realtime Database.');
    } catch (error) { showToast(friendlyError(error)); }
    finally { if (submit) submit.disabled = false; }
  }, true);
  form.addEventListener('reset', () => setTimeout(() => fill(currentProfile), 0));
}

function setupEarn(user, profile) {
  const canvas = document.getElementById('captchaCanvas');
  const ctx = canvas?.getContext('2d');
  const form = document.getElementById('captchaForm');
  const answer = document.getElementById('captchaAnswer');
  const feedback = document.getElementById('captchaFeedback');
  const submitButton = document.getElementById('submitCaptcha');
  const refreshButton = document.getElementById('refreshCaptcha');
  if (!canvas || !form || !answer) return;
  let challenge = '';
  const say = msg => { if (feedback) feedback.textContent = msg; };
  const renderAccount = data => {
    const today = todayKey();
    const active = Number(data.premiumExpiresAt || 0) > Date.now();
    const limit = active ? Number(data.dailyCaptchaLimit || 100) : 100;
    const completed = data.captchaDayKey === today ? Number(data.dailyCompleted || 0) : 0;
    const remaining = Math.max(0, limit - completed);
    text('captchasLeft', `${remaining}/${limit}`);
    text('availableBalance', money(data.availableBalance));
    text('dailyProgressText', `${completed} of ${limit} daily captchas completed. Secure reward credit is awaiting an admin-reviewed task system.`);
    text('taskCounter', 'Practice captcha');
    const bar = document.getElementById('dailyProgressBar'); if (bar) bar.style.width = `${Math.min(100, completed / limit * 100)}%`;
    const rewardNode = document.querySelector('.earn-stat .earn-stat-value.mint'); if (rewardNode) rewardNode.textContent = '$' + Number(data.captchaReward || 0).toFixed(3);
    if (submitButton) submitButton.disabled = false;
  };
  const draw = () => {
    const chars = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
    const values = new Uint32Array(5); crypto.getRandomValues(values);
    challenge = Array.from(values, v => chars[v % chars.length]).join('');
    ctx.clearRect(0,0,canvas.width,canvas.height); ctx.fillStyle='#f1f5ff'; ctx.fillRect(0,0,canvas.width,canvas.height);
    for (let i=0;i<18;i++) { ctx.strokeStyle=`rgba(32,55,84,${Math.random()*.28})`; ctx.beginPath(); ctx.moveTo(Math.random()*canvas.width,Math.random()*canvas.height); ctx.lineTo(Math.random()*canvas.width,Math.random()*canvas.height); ctx.stroke(); }
    ctx.font='bold 38px monospace'; ctx.textAlign='center'; ctx.textBaseline='middle';
    for (let i=0;i<challenge.length;i++) { ctx.save(); ctx.translate(48+i*42,canvas.height/2); ctx.rotate((Math.random()-.5)*.35); ctx.fillStyle='#10243a'; ctx.fillText(challenge[i],0,0); ctx.restore(); }
    say('Practice challenge loaded. Spark-only mode does not automatically credit cash rewards.');
  };
  onValue(dbRef(db, `accounts/${user.uid}`), snap => { if (snap.exists()) renderAccount(snap.val()); }, error => say(friendlyError(error)));
  refreshButton?.addEventListener('click', event => { event.preventDefault(); draw(); });
  form.addEventListener('submit', event => {
    event.preventDefault(); event.stopImmediatePropagation();
    const value = answer.value.trim().toUpperCase();
    if (value && value === challenge) say('Correct captcha! This is practice mode; no money has been credited. A trusted server is required for secure automatic rewards.');
    else say('Incorrect captcha. Please try again.');
    answer.value = ''; draw();
  }, true);
  renderAccount(profile); draw();
}

onAuthStateChanged(auth, async user => {
  currentUser = user;
  if (!requireSignedIn(user)) return;
  if (user && protectedPages.has(page)) {
    try { await initializeProtectedPage(user); }
    catch (error) { console.error('Firebase page initialization failed:', error); showToast(friendlyError(error)); }
  }
});
if (publicPages.has(page)) initializePublicPage();
