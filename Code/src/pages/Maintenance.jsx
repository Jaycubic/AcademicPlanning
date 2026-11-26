import { useEffect, useState } from 'react'
import PropTypes from 'prop-types'

// Self-contained on purpose: no Chakra theme, router or API dependency, so it still renders
// when everything else is unavailable. Styles are scoped under .acp-mt.
const CSS = `
.acp-mt{--bg:#070b16;--ink:#e8edf7;--mute:#9aa7c2;--line:rgba(255,255,255,.09);--glow:#4c8dff;--ok:#3ddc97;
  min-height:100vh;display:grid;place-items:center;padding:24px;position:relative;overflow:hidden;
  background:radial-gradient(1100px 600px at 80% -10%,rgba(76,141,255,.22),transparent 60%),
             radial-gradient(900px 500px at -10% 110%,rgba(61,220,151,.12),transparent 60%),var(--bg);
  color:var(--ink);font-family:Inter,system-ui,-apple-system,"Segoe UI",Roboto,sans-serif}
.acp-mt *{box-sizing:border-box}
.acp-mt::before{content:"";position:absolute;inset:0;pointer-events:none;
  background-image:linear-gradient(var(--line) 1px,transparent 1px),linear-gradient(90deg,var(--line) 1px,transparent 1px);
  background-size:56px 56px;mask-image:radial-gradient(ellipse at center,#000 30%,transparent 75%);opacity:.5}
.acp-mt__card{position:relative;width:min(640px,100%);padding:clamp(28px,5vw,52px);border-radius:24px;
  background:linear-gradient(180deg,rgba(255,255,255,.06),rgba(255,255,255,.02));
  border:1px solid var(--line);backdrop-filter:blur(14px);-webkit-backdrop-filter:blur(14px);
  box-shadow:0 30px 80px -30px rgba(0,0,0,.7),inset 0 1px 0 rgba(255,255,255,.08);text-align:center}
.acp-mt__shield{width:92px;height:92px;margin:0 auto 22px;display:grid;place-items:center;border-radius:28px;
  background:linear-gradient(145deg,rgba(76,141,255,.28),rgba(76,141,255,.06));border:1px solid rgba(76,141,255,.45);
  box-shadow:0 0 0 8px rgba(76,141,255,.07),0 12px 40px -8px rgba(76,141,255,.55);animation:acp-mt-pulse 3.2s ease-in-out infinite}
.acp-mt__badge{display:inline-flex;align-items:center;gap:8px;font-size:12px;letter-spacing:.14em;text-transform:uppercase;
  color:var(--glow);font-weight:600;margin-bottom:14px}
.acp-mt__dot{width:8px;height:8px;border-radius:50%;background:var(--glow);animation:acp-mt-blink 1.6s ease-in-out infinite}
.acp-mt h1{margin:0 0 12px;font-size:clamp(26px,4.6vw,38px);line-height:1.12;letter-spacing:-.02em;font-weight:700}
.acp-mt__lead{margin:0 auto 26px;max-width:46ch;color:var(--mute);font-size:clamp(15px,2.2vw,17px);line-height:1.6}
.acp-mt__facts{display:grid;gap:10px;margin:0 0 26px;padding:0;list-style:none;text-align:left}
.acp-mt__facts li{display:flex;gap:12px;align-items:flex-start;padding:12px 14px;border-radius:14px;
  background:rgba(255,255,255,.035);border:1px solid var(--line);font-size:14.5px;color:#c9d3e8;line-height:1.5}
.acp-mt__tick{flex:none;margin-top:2px;color:var(--ok)}
.acp-mt__eta{display:inline-block;margin:0 0 20px;padding:8px 14px;border-radius:999px;font-size:13.5px;
  background:rgba(76,141,255,.12);border:1px solid rgba(76,141,255,.35);color:#cfe0ff}
.acp-mt__foot{margin:0;font-size:12.5px;color:var(--mute);display:flex;justify-content:center;gap:10px;flex-wrap:wrap}
.acp-mt__bar{height:3px;width:100%;margin-top:26px;border-radius:3px;background:var(--line);overflow:hidden}
.acp-mt__bar i{display:block;height:100%;width:38%;border-radius:3px;
  background:linear-gradient(90deg,transparent,var(--glow),transparent);animation:acp-mt-slide 2.4s ease-in-out infinite}
@keyframes acp-mt-pulse{50%{box-shadow:0 0 0 14px rgba(76,141,255,.03),0 12px 56px -8px rgba(76,141,255,.7)}}
@keyframes acp-mt-blink{50%{opacity:.25}}
@keyframes acp-mt-slide{0%{transform:translateX(-120%)}100%{transform:translateX(300%)}}
@media (prefers-reduced-motion:reduce){.acp-mt__shield,.acp-mt__dot,.acp-mt__bar i{animation:none}}
`

function formatEta(eta) {
  if (!eta) return null
  const d = new Date(eta)
  if (Number.isNaN(d.getTime())) return String(eta)
  return d.toLocaleString(undefined, { dateStyle: 'medium', timeStyle: 'short' })
}

export default function Maintenance({ message, eta }) {
  const [checkedAt, setCheckedAt] = useState(() => new Date())
  useEffect(() => {
    const t = setInterval(() => setCheckedAt(new Date()), 30000)
    return () => clearInterval(t)
  }, [])
  const etaText = formatEta(eta)

  return (
    <main className="acp-mt" aria-labelledby="acp-mt-title">
      <style>{CSS}</style>
      <section className="acp-mt__card" role="status" aria-live="polite">
        <div className="acp-mt__shield" aria-hidden="true">
          <svg width="44" height="44" viewBox="0 0 24 24" fill="none" stroke="#9cc2ff" strokeWidth="1.6"
            strokeLinecap="round" strokeLinejoin="round">
            <path d="M12 2.5 4.5 5.6v5.7c0 4.6 3.1 8.2 7.5 10.2 4.4-2 7.5-5.6 7.5-10.2V5.6L12 2.5Z" />
            <rect x="9" y="10.5" width="6" height="4.6" rx="1.1" />
            <path d="M10.4 10.5V9.2a1.6 1.6 0 0 1 3.2 0v1.3" />
          </svg>
        </div>
        <div className="acp-mt__badge"><span className="acp-mt__dot" />Scheduled maintenance</div>
        <h1 id="acp-mt-title">{message || 'System is under Security Maintenance'}</h1>
        <p className="acp-mt__lead">
          We are applying important security upgrades to the Academic Management System.
          Sign-in is temporarily unavailable while this work is completed.
        </p>
        <ul className="acp-mt__facts">
          <li><svg className="acp-mt__tick" width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="m5 12.5 4.2 4.2L19 7" /></svg>No action is needed from you.</li>
          <li><svg className="acp-mt__tick" width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="m5 12.5 4.2 4.2L19 7" /></svg>This page checks automatically and takes you back to sign-in when the system is ready.</li>
          <li><svg className="acp-mt__tick" width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="m5 12.5 4.2 4.2L19 7" /></svg>If you have an urgent academic request, please contact the Program Office.</li>
        </ul>
        {etaText && <p className="acp-mt__eta">Expected back: <strong>{etaText}</strong></p>}
        <p className="acp-mt__foot">
          <span>FLAME University · Academic Management System</span>
          <span>Last checked {checkedAt.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}</span>
        </p>
        <div className="acp-mt__bar" aria-hidden="true"><i /></div>
      </section>
    </main>
  )
}

Maintenance.propTypes = {
  message: PropTypes.string,
  eta: PropTypes.string,
}
