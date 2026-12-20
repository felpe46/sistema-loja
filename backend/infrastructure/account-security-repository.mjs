export function accountSecurityRepository({ get, all, run }) {
  return {
    user: (id) => get('SELECT * FROM users WHERE id=?', id),
    setEmail: (id, email) => run('UPDATE users SET email=? WHERE id=?', email, id),
    login: (login) => get('SELECT * FROM users WHERE login=?', login),
    operation: (user, key) => get('SELECT signature,result FROM requests WHERE user_id=? AND key=?', user, key),
    remember: (user, key, signature, result) => run('INSERT INTO requests(user_id,key,signature,result) VALUES(?,?,?,?)',
      user, key, signature, JSON.stringify(result)),
    credential: (id, hash, temporary, expires, now) => run(`UPDATE users SET password=?,must_change=?,
      temp_expires=?,password_changed=? WHERE id=?`, hash, temporary ? 1 : 0, expires, now, id),
    revoke: (id, except = '') => run('DELETE FROM sessions WHERE user_id=? AND id<>?', id, except),
    invalidateChallenges: (id) => run('DELETE FROM security_challenges WHERE user_id=?', id),
    session: (hash) => get('SELECT s.*,u.role FROM sessions s JOIN users u ON u.id=s.user_id WHERE s.token=? AND u.active=1', hash),
    sessionId: (id) => get('SELECT * FROM sessions WHERE id=?', id),
    issue: (s) => run(`INSERT INTO sessions(token,user_id,expires,id,created,last_activity,reauthenticated,ip,user_agent,device)
      VALUES(?,?,?,?,?,?,?,?,?,?)`, s.hash, s.user, s.expires, s.id, s.now, s.now, s.recent, s.ip, s.agent, s.device),
    rotate: (id, hash, now) => run('UPDATE sessions SET token=?,reauthenticated=?,last_activity=? WHERE id=?', hash, now, now, id),
    activity: (id, now) => run('UPDATE sessions SET last_activity=? WHERE id=?', now, id),
    deleteSession: (id) => run('DELETE FROM sessions WHERE id=?', id),
    sessions: (user, administrator) => all(`SELECT s.id,s.user_id,s.created,s.last_activity,s.expires,s.ip,s.user_agent,u.name
      FROM sessions s JOIN users u ON u.id=s.user_id WHERE u.active=1 ${administrator ? '' : 'AND s.user_id=?'}
      ORDER BY s.created DESC`, ...(administrator ? [] : [user])),
    audit: (e) => run('INSERT INTO security_events(at,actor,target,event,success,ip,device) VALUES(?,?,?,?,?,?,?)',
      e.at, e.actor || null, e.target || null, e.event, e.success ? 1 : 0, e.ip, e.device),
    events: (before, limit) => all(`SELECT e.*,a.name AS actor_name,t.name AS target_name FROM security_events e
      LEFT JOIN users a ON a.id=e.actor LEFT JOIN users t ON t.id=e.target
      WHERE e.id<? ORDER BY e.id DESC LIMIT ?`, before, limit),
    challenge: (token) => get('SELECT * FROM security_challenges WHERE token=?', token),
    saveChallenge: (c) => run('INSERT INTO security_challenges(token,user_id,kind,secret,expires,password_version) VALUES(?,?,?,?,?,?)',
      c.hash, c.user, c.kind, c.secret, c.expires, c.version),
    invalidateEmailChallenges: (id, kind) => run('DELETE FROM security_challenges WHERE user_id=? AND kind=?', id, kind),
    emailDeliveryLimit: (id) => get('SELECT next_allowed FROM email_delivery_limits WHERE user_id=?', id),
    reserveEmailDelivery: (id, until) => run(`INSERT INTO email_delivery_limits(user_id,next_allowed) VALUES(?,?)
      ON CONFLICT(user_id) DO UPDATE SET next_allowed=excluded.next_allowed`, id, until),
    failedChallenge: (hash) => {
      run('UPDATE security_challenges SET attempts=attempts+1 WHERE token=?', hash);

    },
    deleteChallenge: (token) => run('DELETE FROM security_challenges WHERE token=?', token),
    rememberBrowser: (user, device, hash, expires) => run(`INSERT INTO mfa_browsers(user_id,device,token_hash,expires)
      VALUES(?,?,?,?) ON CONFLICT(user_id,device) DO UPDATE SET token_hash=excluded.token_hash,expires=excluded.expires`,
      user, device, hash, expires),
    rememberedBrowser: (user, device, hash, now) => get(`SELECT 1 FROM mfa_browsers
      WHERE user_id=? AND device=? AND token_hash=? AND expires>?`, user, device, hash, now),
    forgetBrowser: (user, device) => run('DELETE FROM mfa_browsers WHERE user_id=? AND device=?', user, device),
    forgetOtherBrowsers: (user, device) => run('DELETE FROM mfa_browsers WHERE user_id=? AND device<>?', user, device),
    enableMfa: (id, secret, counter) => run('UPDATE users SET totp_enabled=1,totp_secret=?,totp_last_counter=? WHERE id=?', secret, counter, id),
    useCounter: (id, counter) => run('UPDATE users SET totp_last_counter=? WHERE id=? AND totp_last_counter<?', counter, id, counter).changes,
    disableMfa: (id) => run('UPDATE users SET totp_enabled=0,totp_secret=NULL,totp_last_counter=-1 WHERE id=?', id),
    clearRecovery: (id) => run('DELETE FROM recovery_codes WHERE user_id=?', id),
    addRecovery: (id, hash) => run('INSERT INTO recovery_codes(user_id,hash) VALUES(?,?)', id, hash),
    useRecovery: (id, hash, now) => run('UPDATE recovery_codes SET used=? WHERE user_id=? AND hash=? AND used IS NULL', now, id, hash).changes,
    recoveryCount: (id) => get('SELECT count(*) AS count FROM recovery_codes WHERE user_id=? AND used IS NULL', id).count,
    limit: (key) => get('SELECT * FROM login_limits WHERE key=?', key),
    setLimit: (key, attempts, started, blocked) => run(`INSERT INTO login_limits VALUES(?,?,?,?)
      ON CONFLICT(key) DO UPDATE SET attempts=excluded.attempts,started=excluded.started,blocked_until=excluded.blocked_until`, key, attempts, started, blocked),
    clearLimit: (key) => run('DELETE FROM login_limits WHERE key=?', key),
    cleanup: (now) => {
      run('DELETE FROM sessions WHERE expires<=?', now);
      run('DELETE FROM security_challenges WHERE expires<=?', now);
      run('DELETE FROM mfa_browsers WHERE expires<=?', now);
      run('DELETE FROM login_limits WHERE started<? AND blocked_until<?', now - 86400000, now);
      run('DELETE FROM security_events WHERE at<?', now - 90 * 86400000);
    },
  };
}
