// موقعي — دالة الحسابات: تسجيل بالرقم، إضافة عضو من صاحب المكتب، تصفير باسورد عضو
// مفتاح الخدمة بيقعد هنا على السيرفر بس، ومش بيتبعت للكلاينت أبدًا.
import { createClient } from "jsr:@supabase/supabase-js@2";

const PHONE_DOMAIN = "@phone.mawqii.local";
const ROLES = ["office", "engineer", "client", "contractor"];

const CORS = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};

// مفاتيح Supabase الجديدة بتيجي كـ JSON dictionary؛ بناخد المفتاح الافتراضي
function pickKey(envName: string, legacyName: string): string {
  const raw = Deno.env.get(envName);
  if (raw) {
    try {
      const obj = JSON.parse(raw);
      if (obj && typeof obj === "object") {
        if (typeof obj.default === "string") return obj.default;
        const vals = Object.values(obj).filter((v) => typeof v === "string") as string[];
        if (vals.length) return vals[0];
      }
    } catch { /* مش JSON، نكمل */ }
  }
  return Deno.env.get(legacyName) || "";
}

function json(body: unknown, status = 200) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { ...CORS, "Content-Type": "application/json" },
  });
}

// 01xxxxxxxxx / +201xxxxxxxxx / 00201xxxxxxxxx / 201xxxxxxxxx  ->  1xxxxxxxxx
function normPhone(v: unknown): string {
  let s = String(v ?? "").replace(/[^\d+]/g, "");
  if (s.startsWith("+")) s = s.slice(1);
  if (s.startsWith("00")) s = s.slice(2);
  if (s.startsWith("20") && s.length >= 12) s = s.slice(2);
  if (s.startsWith("0")) s = s.slice(1);
  if (!/^1[0125]\d{8}$/.test(s)) return "";
  return s;
}
const canon = (n: string) => "20" + n;
const phoneEmail = (n: string) => canon(n) + PHONE_DOMAIN;

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: CORS });
  if (req.method !== "POST") return json({ error: "method not allowed" }, 405);

  const SB_URL = Deno.env.get("SUPABASE_URL")!;
  const ANON = pickKey("SUPABASE_PUBLISHABLE_KEYS", "SUPABASE_ANON_KEY");
  const SERVICE = pickKey("SUPABASE_SECRET_KEYS", "SUPABASE_SERVICE_ROLE_KEY");
  const admin = createClient(SB_URL, SERVICE, {
    auth: { persistSession: false, autoRefreshToken: false },
  });

  let body: any = {};
  try {
    body = await req.json();
  } catch {
    return json({ error: "طلب غير صالح" }, 400);
  }
  const action = String(body.action || "");

  try { sk = JSON.parse(rawS); } catch { sk = "notjson"; }
    try { pk = JSON.parse(rawP); } catch { pk = "notjson"; }
    return json({ skKeys: sk && typeof sk === "object" ? Object.keys(sk) : sk, pkKeys: pk && typeof pk === "object" ? Object.keys(pk) : pk, svcLen: SERVICE.length, anonLen: ANON.length, same: SERVICE === ANON, legacyLen: (Deno.env.get("SUPABASE_SERVICE_ROLE_KEY") || "").length, svcHead: SERVICE.slice(0, 10), anonHead: ANON.slice(0, 10) });
  }

  try {
    if (action === "signup") {
      const ident = String(body.email || "").trim().toLowerCase();
      const phone = normPhone(body.phone);
      if (!ident && !phone) return json({ error: "اكتب إيميل أو رقم موبايل صح" }, 400);
      if (ident && !/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(ident)) return json({ error: "اكتب إيميل صح" }, 400);
      const password = String(body.password || "");
      if (password.length < 6) return json({ error: "الباسورد لازم 6 حروف على الأقل" }, 400);
      const office = String(body.office || "").trim();
      const fullName = String(body.full_name || "").trim();
      const em = ident || phoneEmail(phone);
      const meta: Record<string, string> = { full_name: fullName, office };
      if (phone) meta.phone = canon(phone);

      const { data: created, error } = await admin.auth.admin.createUser({
        email: em, password, email_confirm: true, user_metadata: meta,
      });
      if (error) {
        const msg = /already|registered|exists/i.test(error.message)
          ? "الحساب ده متسجل بالفعل، سجّل دخول" : error.message;
        return json({ error: msg }, 400);
      }
      return json({ ok: true, user_id: created.user?.id, login: em });
    }

    const authHeader = req.headers.get("Authorization") || "";
    if (!authHeader.startsWith("Bearer ")) return json({ error: "لازم تسجل دخول" }, 401);
    const asUser = createClient(SB_URL, ANON, {
      global: { headers: { Authorization: authHeader } },
      auth: { persistSession: false },
    });
    const { data: userData, error: userErr } = await asUser.auth.getUser();
    const caller = userData?.user;
    if (userErr || !caller) return json({ error: "انتهت الجلسة، سجّل دخول تاني" }, 401);

    const { data: mem, error: memErr } = await asUser
      .from("office_members")
      .select("office_id, role")
      .eq("user_id", caller.id)
      .limit(1)
      .maybeSingle();
    if (memErr) return json({ error: "مش قادر أتأكد من عضويتك: " + memErr.message }, 500);
    if (!mem || mem.role !== "owner") return json({ error: "الإجراء ده لصاحب المكتب بس" }, 403);

    if (action === "add-member") {
      const emailIn = String(body.email || "").trim().toLowerCase();
      const phoneIn = normPhone(body.phone);
      if (!emailIn && !phoneIn) return json({ error: "اكتب إيميل أو رقم موبايل صح" }, 400);
      if (emailIn && !/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(emailIn)) return json({ error: "اكتب إيميل صح" }, 400);
      const password = String(body.password || "");
      if (password.length < 6) return json({ error: "الباسورد لازم 6 حروف على الأقل" }, 400);
      const role = String(body.role || "");
      if (!ROLES.includes(role)) return json({ error: "الدور غير معروف" }, 400);
      const fullName = String(body.full_name || "").trim();
      const em = emailIn || phoneEmail(phoneIn);
      const meta: Record<string, string> = { full_name: fullName };
      if (phoneIn) meta.phone = canon(phoneIn);

      const { error: invErr } = await asUser.rpc("office_invite_upsert", { p_email: em, p_role: role });
      if (invErr) {
        return json({ error: "مش قادر أجهز الإضافة: " + invErr.message }, 500);
      }

      const { data: created, error } = await admin.auth.admin.createUser({
        email: em, password, email_confirm: true, user_metadata: meta,
      });
      if (error) {
        await asUser.rpc("office_cancel_invite", { p_email: em });
        const msg = /already|registered|exists/i.test(error.message) ? "الحساب ده متسجل بالفعل" : error.message;
        return json({ error: msg }, 400);
      }
      const newId = created.user?.id;
      // التريجر بياخد الدعوة ويضم العضو للمكتب بالدور؛ بنتأكد وننضف
      const { data: got } = await asUser
        .from("office_members").select("user_id, role")
        .eq("office_id", mem.office_id).eq("user_id", newId).maybeSingle();
      await asUser.rpc("office_cancel_invite", { p_email: em });
      if (!got) return json({ error: "الحساب اتعمل بس مش اتضاف للمكتب، جرّب تاني" }, 500);
      return json({ ok: true, user_id: newId, login: em, role: got.role });
    }

    if (action === "reset-password") {
      const password = String(body.password || "");
      if (password.length < 6) return json({ error: "الباسورد لازم 6 حروف على الأقل" }, 400);
      const target = String(body.user_id || "");
      if (!target) return json({ error: "العضو مش محدد" }, 400);
      const { data: tm } = await asUser
        .from("office_members")
        .select("office_id")
        .eq("user_id", target)
        .maybeSingle();
      if (!tm || tm.office_id !== mem.office_id) return json({ error: "العضو ده مش في مكتبك" }, 403);
      const { error } = await admin.auth.admin.updateUserById(target, { password });
      if (error) return json({ error: error.message }, 400);
      return json({ ok: true });
    }

    return json({ error: "إجراء غير معروف" }, 400);
  } catch (e) {
    return json({ error: (e as Error)?.message || "حصل خطأ" }, 500);
  }
});
