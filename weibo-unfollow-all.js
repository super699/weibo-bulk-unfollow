/*
 * Weibo bulk unfollow
 * Run in DevTools Console on your own "following" page at weibo.com.
 * Config: CONFIG.dryRun=true previews targets. Set window.__weiboUnfollowStop=true to stop.
 * Note: Weibo can hide "abnormal/protected" accounts; they have no uid in the API and cannot be auto-unfollowed.
 */
(async () => {
  'use strict';
  const CONFIG = { delayMs: 600, maxRetries: 2, retryDelayMs: 1600, maxPages: 100, dryRun: false };
  const sleep = ms => new Promise(r => setTimeout(r, ms));
  const log = (...a) => console.log('[weibo-unfollow]', ...a);
  const warn = (...a) => console.warn('[weibo-unfollow]', ...a);

  if (location.hostname !== 'weibo.com' && !location.hostname.endsWith('.weibo.com')) throw new Error('Run this on weibo.com');
  const patterns = [/\/u\/page\/follow\/(\d+)/, /\/u\/(\d+)\/follow/, /\/u\/(\d+)(?:[/?#]|$)/, /[?&]uid=(\d+)/];
  let uid;
  for (const re of patterns) { const m = location.href.match(re); if (m) { uid = m[1]; break; } }
  if (!uid) throw new Error('Cannot parse uid from URL; open your own following page first');

  const cookie = name => {
    for (const part of document.cookie.split(';')) {
      const item = part.trim(), at = item.indexOf('=');
      if (at > 0 && item.slice(0, at) === name) return decodeURIComponent(item.slice(at + 1));
    }
    return '';
  };
  const headers = (extra = {}) => {
    const xsrf = cookie('XSRF-TOKEN');
    return { Accept: 'application/json, text/plain, */*', 'x-requested-with': 'XMLHttpRequest', ...(xsrf ? { 'x-xsrf-token': xsrf } : {}), ...extra };
  };  const request = async (url, options = {}) => {
    let last;
    for (let attempt = 0; attempt <= CONFIG.maxRetries; attempt++) {
      try {
        const res = await fetch(url, { ...options, credentials: 'include', headers: headers(options.headers) });
        const text = await res.text();
        let json;
        try { json = JSON.parse(text); } catch { throw new Error(`Non-JSON response: ${text.slice(0, 160)}`); }
        if (!res.ok) throw new Error(`HTTP ${res.status}: ${text.slice(0, 160)}`);
        return json;
      } catch (e) {
        last = e;
        if (attempt < CONFIG.maxRetries) await sleep(CONFIG.retryDelayMs);
      }
    }
    throw last;
  };

  window.__weiboUnfollowStop = false;
  log(`uid=${uid}`);
  const seen = new Set(), targets = [];
  let reportedTotal = null, hasFiltered = false;
  for (let page = 1; page <= CONFIG.maxPages; page++) {
    const json = await request(`/ajax/friendships/friends?page=${page}&uid=${uid}`);
    const users = Array.isArray(json.users) ? json.users : [];
    if (typeof json.total_number === 'number') reportedTotal = json.total_number;
    if (json.has_filtered_attentions === true) hasFiltered = true;
    let added = 0;
    for (const u of users) {
      const id = String(u.idstr || u.id || '');
      if (!id || seen.has(id)) continue;
      seen.add(id); targets.push({ id, name: u.screen_name || u.name || id }); added++;
    }
    log(`page ${page}: ${users.length} rows, +${added}, total targets=${targets.length}`);
    if (users.length === 0) break;
  }
  log(`loaded: actionable=${targets.length}, API total=${reportedTotal ?? 'unknown'}`);

  if (CONFIG.dryRun) {
    const result = { uid, dryRun: true, found: targets.length, reportedTotal, hasFiltered, targets };
    window.__weiboUnfollowResult = result;
    log('dryRun=true, not unfollowing', result);
    return result;
  }  if (targets.length === 0) {
    const result = { uid, found: 0, unfollowed: 0, failed: [], reportedTotal, hasFiltered };
    window.__weiboUnfollowResult = result;
    warn('No visible targets. If the API still reports a count, those accounts are hidden by Weibo and cannot be auto-unfollowed.');
    return result;
  }

  const failed = [];
  let unfollowed = 0;
  for (let i = 0; i < targets.length; i++) {
    if (window.__weiboUnfollowStop === true) {
      warn('Stop flag detected; stopping early');
      break;
    }
    const target = targets[i];
    let success = false, lastError = '';
    for (let attempt = 0; attempt <= CONFIG.maxRetries; attempt++) {
      try {
        const json = await request('/ajax/friendships/destory', {
          method: 'POST',
          headers: { 'Content-Type': 'application/x-www-form-urlencoded; charset=UTF-8' },
          body: `uid=${encodeURIComponent(target.id)}`,
        });
        success = json.ok === 1 || json.ok === true || json.following === false;
        if (!success) lastError = json.message || JSON.stringify(json).slice(0, 200);
      } catch (e) {
        lastError = e instanceof Error ? e.message : String(e);
      }
      if (success) break;
      if (attempt < CONFIG.maxRetries) await sleep(CONFIG.retryDelayMs);
    }
    if (success) {
      unfollowed++;
      log(`[${i + 1}/${targets.length}] unfollowed: ${target.name} (${target.id})`);
    } else {
      failed.push({ ...target, error: lastError });
      warn(`[${i + 1}/${targets.length}] failed: ${target.name} (${target.id}) - ${lastError}`);
    }
    if (i < targets.length - 1) await sleep(CONFIG.delayMs);
  }  let remaining = null, finalFiltered = hasFiltered, profileFriendsCount = null;
  try {
    const json = await request(`/ajax/friendships/friends?page=1&uid=${uid}`);
    if (typeof json.total_number === 'number') remaining = json.total_number;
    if (json.has_filtered_attentions === true) finalFiltered = true;
  } catch (e) { warn('Failed to read final count:', e); }
  try {
    const json = await request(`/ajax/profile/info?uid=${uid}`);
    profileFriendsCount = json?.data?.user?.friends_count ?? null;
  } catch {}

  const result = { uid, found: targets.length, unfollowed, failed, remaining, profileFriendsCount, hiddenFiltered: finalFiltered, finishedAt: new Date().toISOString() };
  window.__weiboUnfollowResult = result;
  log('done:', result);
  if ((remaining ?? profileFriendsCount ?? 0) > 0 && finalFiltered) {
    warn('Some accounts are hidden by Weibo as abnormal/protected; the API exposes only the count, not their uids. Use the Weibo app or contact support for those.');
  }
  return result;
})().catch(error => { console.error('[weibo-unfollow] fatal:', error); throw error; });