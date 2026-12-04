/**
 * 每天戳一下 Supabase：免費方案 7 天沒什麼人用會被暫停（寒暑假可能碰到），暫停期間網站不能用。
 * Vercel Cron 每天呼叫一次（vercel.json 的 crons，只在正式站＝main 跑）；用的是前台本來就公開的金鑰，只讀公開資料。
 * ponytail: 一次打三支讀取，官方說「每天幾個 request」就夠；還是被暫停的話改成一天多打幾次或升級 Pro
 */
export default async function handler(req, res) {
  const url = process.env.VITE_SUPABASE_URL
  const key = process.env.VITE_SUPABASE_ANON_KEY
  const hits = await Promise.all(['equipment', 'space', 'rental_blackouts'].map(t =>
    fetch(`${url}/rest/v1/${t}?select=*&limit=1`, { headers: { apikey: key, Authorization: `Bearer ${key}` } })
  ))
  res.status(hits.every(r => r.ok) ? 200 : 502).json(hits.map(r => r.status))
}
