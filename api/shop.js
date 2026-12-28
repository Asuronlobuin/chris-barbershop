import { db, events } from "hatchable";
export const access = "public";

const hex = (bytes) => Array.from(new Uint8Array(bytes)).map(x => x.toString(16).padStart(2, "0")).join("");
const fromHex = (s) => new Uint8Array((s.match(/.{2}/g) || []).map(x => parseInt(x, 16)));
async function hashPin(pin, saltHex) {
  const salt = saltHex ? fromHex(saltHex) : crypto.getRandomValues(new Uint8Array(16));
  const key = await crypto.subtle.importKey("raw", new TextEncoder().encode(String(pin)), "PBKDF2", false, ["deriveBits"]);
  const bits = await crypto.subtle.deriveBits({name:"PBKDF2", salt, iterations:120000, hash:"SHA-256"}, key, 256);
  return {salt:hex(salt), hash:hex(bits)};
}
async function barberOk(pin) {
  const {rows} = await db.query("SELECT barber_pin_hash, barber_pin_salt FROM shop_settings WHERE id=true");
  if (!rows[0]?.barber_pin_hash || !pin) return false;
  const candidate = await hashPin(pin, rows[0].barber_pin_salt);
  return candidate.hash === rows[0].barber_pin_hash;
}
async function changed() { try { await events.publish("goldline-queue","changed",{at:Date.now()}); } catch (_) {} }
export default async function(req,res) {
  try {
    if (req.method === "GET") {
      const {rows:settingsRows} = await db.query("SELECT shop_name, default_minutes, opening_time, closing_time, slot_interval, queue_open, (barber_pin_hash IS NOT NULL) AS pin_configured FROM shop_settings WHERE id=true");
      const {rows:queue} = await db.query("WITH active_queue AS (SELECT id, ROW_NUMBER() OVER (ORDER BY CASE WHEN status='in_chair' THEN 0 ELSE 1 END, queue_no) AS display_no FROM queue_entries WHERE status IN ('waiting','in_chair')) SELECT q.id, a.display_no AS queue_no, q.customer_name, q.service, q.status, q.joined_at, q.started_at, q.duration_seconds, q.completed_at FROM queue_entries q JOIN active_queue a ON a.id=q.id ORDER BY a.display_no");
      const {rows:bookings} = await db.query("SELECT id, customer_name, phone, service, booking_date::text, booking_time, duration_minutes, status FROM appointments WHERE booking_date >= CURRENT_DATE AND status='booked' ORDER BY booking_date, booking_time LIMIT 200");
      const {rows:today} = await db.query("SELECT id, customer_name, phone, service, booking_date::text, booking_time, duration_minutes, status FROM appointments WHERE booking_date=CURRENT_DATE AND status='booked' ORDER BY booking_time");
      return res.json({settings:settingsRows[0],queue,bookings,today});
    }
    if (req.method !== "POST") return res.status(405).json({error:"Method not allowed"});
    const b = req.body || {};
    if (b.action === "setup-pin") {
      const {rows} = await db.query("SELECT barber_pin_hash FROM shop_settings WHERE id=true");
      if (rows[0]?.barber_pin_hash) return res.status(409).json({error:"A barber PIN is already configured. Please sign in."});
      if (!/^\d{4,8}$/.test(String(b.pin || ""))) return res.status(400).json({error:"Choose a PIN of 4 to 8 digits."});
      const h = await hashPin(b.pin);
      await db.query("UPDATE shop_settings SET barber_pin_hash=$1, barber_pin_salt=$2, updated_at=now() WHERE id=true",[h.hash,h.salt]);
      return res.json({ok:true});
    }
    if (b.action === "login") return res.json({ok:await barberOk(b.pin)});
    if (b.action === "join") {
      const {rows:s} = await db.query("SELECT queue_open, default_minutes FROM shop_settings WHERE id=true");
      if (!s[0]?.queue_open) return res.status(409).json({error:"The queue is currently closed. Please book an appointment."});
      const name = String(b.name || "").trim().slice(0,70);
      const phone = String(b.phone || "").trim().slice(0,30);
      if (!name || !phone) return res.status(400).json({error:"Enter your name and phone number."});
      const {rows} = await db.query("INSERT INTO queue_entries (customer_name,phone,service,duration_seconds) VALUES ($1,$2,$3,$4) RETURNING id,queue_no,customer_name,service,status,joined_at,duration_seconds",[name,phone,String(b.service || "Haircut").slice(0,50),Number(s[0].default_minutes)*60]);
      await changed();
      return res.json({ok:true,entry:rows[0]});
    }
    if (b.action === "book") {
      const name=String(b.name||"").trim().slice(0,70), phone=String(b.phone||"").trim().slice(0,30);
      const date=String(b.date||""), time=String(b.time||"");
      if (!name || !phone || !/^\d{4}-\d{2}-\d{2}$/.test(date) || !/^([01]\d|2[0-3]):[0-5]\d$/.test(time)) return res.status(400).json({error:"Complete all booking details."});
      const kenyaParts = new Intl.DateTimeFormat("en-GB", {timeZone:"Africa/Nairobi",hour:"2-digit",minute:"2-digit",hourCycle:"h23"}).formatToParts(new Date());
      const todayKenya = new Intl.DateTimeFormat("en-CA", {timeZone:"Africa/Nairobi",year:"numeric",month:"2-digit",day:"2-digit"}).format(new Date());
      const currentKenyaMinutes = Number(kenyaParts.find(x=>x.type==="hour").value)*60 + Number(kenyaParts.find(x=>x.type==="minute").value);
      const requestedMinutes = Number(time.slice(0,2))*60 + Number(time.slice(3,5));
      if (date < todayKenya || (date === todayKenya && requestedMinutes <= currentKenyaMinutes + 15)) return res.status(400).json({error:"Choose a future appointment time. Same-day bookings are welcome when the time is still available."});
      const {rows:s}=await db.query("SELECT default_minutes, opening_time, closing_time, slot_interval FROM shop_settings WHERE id=true");
      if (time < s[0].opening_time || time >= s[0].closing_time) return res.status(400).json({error:"That time is outside opening hours."});
      const {rows}=await db.query("INSERT INTO appointments (customer_name,phone,service,booking_date,booking_time,duration_minutes) VALUES ($1,$2,$3,$4,$5,$6) ON CONFLICT (booking_date,booking_time) DO NOTHING RETURNING id,customer_name,booking_date::text,booking_time,service,duration_minutes",[name,phone,String(b.service||"Haircut").slice(0,50),date,time,s[0].default_minutes]);
      if (!rows.length) return res.status(409).json({error:"That time has just been booked. Please choose another slot."});
      await changed();
      return res.json({ok:true,booking:rows[0]});
    }
    if (!(await barberOk(b.pin))) return res.status(401).json({error:"Barber PIN required."});
    if (b.action === "walkin-add") {
      const name=String(b.name||"").trim().slice(0,70);
      const phone=String(b.phone||"").trim().slice(0,30);
      const mins=Math.max(5,Math.min(180,Number(b.minutes)||30));
      const service=String(b.service||"Haircut").slice(0,50);
      if (!name) return res.status(400).json({error:"Enter the walk-in customer's name."});
      const {rows}=await db.query("INSERT INTO queue_entries (customer_name,phone,service,duration_seconds,status,started_at) VALUES ($1,$2,$3,$4,CASE WHEN EXISTS (SELECT 1 FROM queue_entries WHERE status='in_chair') THEN 'waiting' ELSE 'in_chair' END,CASE WHEN EXISTS (SELECT 1 FROM queue_entries WHERE status='in_chair') THEN NULL ELSE now() END) RETURNING id,queue_no,customer_name,service,status,joined_at,started_at,duration_seconds",[name,phone,service,mins*60]);
      await changed();
      return res.json({ok:true,entry:rows[0],started:rows[0].status==="in_chair"});
    }
    if (b.action === "next") {
      const {rows}=await db.query("WITH finished AS (UPDATE queue_entries SET status='completed',completed_at=now() WHERE status='in_chair' RETURNING id), candidate AS (SELECT id FROM queue_entries WHERE status='waiting' ORDER BY queue_no LIMIT 1), started AS (UPDATE queue_entries q SET status='in_chair',started_at=now() FROM candidate c WHERE q.id=c.id RETURNING q.id,q.queue_no,q.customer_name,q.duration_seconds) SELECT * FROM started");
      await changed();
      return res.json({ok:true,current:rows[0]||null});
    }
    if (b.action === "clear-active") {
      const {rows}=await db.query("UPDATE queue_entries SET status='completed',completed_at=now() WHERE status='in_chair' AND id=$1 RETURNING id,customer_name,queue_no",[b.id]);
      if (!rows.length) return res.status(404).json({error:"There is no matching customer currently being served."});
      await changed();
      return res.json({ok:true,completed:rows[0]});
    }
    if (b.action === "start-customer") {
      const {rows:active}=await db.query("SELECT id FROM queue_entries WHERE status='in_chair' LIMIT 1");
      if (active.length) return res.status(409).json({error:"Finish or move the current haircut before starting another customer."});
      const {rows}=await db.query("UPDATE queue_entries SET status='in_chair',started_at=now() WHERE id=$1 AND status='waiting' RETURNING id,queue_no,customer_name,duration_seconds",[b.id]);
      if (!rows.length) return res.status(404).json({error:"That customer is no longer waiting. Refresh the queue."});
      await changed();
      return res.json({ok:true,current:rows[0]});
    }
    if (b.action === "start") {
      const {rows}=await db.query("WITH candidate AS (SELECT id FROM queue_entries WHERE status='waiting' ORDER BY queue_no LIMIT 1) UPDATE queue_entries q SET status='in_chair',started_at=now() FROM candidate c WHERE q.id=c.id RETURNING q.id,q.queue_no,q.customer_name,q.duration_seconds");
      await changed();
      return res.json({ok:true,current:rows[0]||null});
    }
    if (b.action === "duration") {
      const mins=Math.max(5,Math.min(180,Number(b.minutes)||30));
      await db.query("UPDATE shop_settings SET default_minutes=$1,updated_at=now() WHERE id=true",[mins]);
      await db.query("UPDATE queue_entries SET duration_seconds=$1,started_at=now() WHERE status='in_chair'",[mins*60]);
      await changed();
      return res.json({ok:true,minutes:mins});
    }
    if (b.action === "queue-toggle") {
      await db.query("UPDATE shop_settings SET queue_open=$1,updated_at=now() WHERE id=true",[!!b.open]);
      await changed();
      return res.json({ok:true,open:!!b.open});
    }
    if (b.action === "shop-settings") {
      const opening=String(b.opening||"08:00"), closing=String(b.closing||"20:00"), shop=String(b.shop||"GoldLine Barber").trim().slice(0,70);
      if (!/^([01]\d|2[0-3]):[0-5]\d$/.test(opening) || !/^([01]\d|2[0-3]):[0-5]\d$/.test(closing) || closing<=opening) return res.status(400).json({error:"Enter valid opening and closing times."});
      await db.query("UPDATE shop_settings SET shop_name=$1,opening_time=$2,closing_time=$3,updated_at=now() WHERE id=true",[shop||"GoldLine Barber",opening,closing]);
      await changed();
      return res.json({ok:true});
    }
    if (b.action === "cancel-booking") {
      await db.query("UPDATE appointments SET status='cancelled' WHERE id=$1",[b.id]);
      await changed();
      return res.json({ok:true});
    }
    return res.status(400).json({error:"Unknown action."});
  } catch (e) {
    console.log("shop API error",e?.message);
    return res.status(500).json({error:"Something went wrong. Please try again."});
  }
}