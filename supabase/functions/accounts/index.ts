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
  const ANON = Deno.env.get("SUPABASE_ANON_KEY") ?? Deno.env.get("SUPABASE_PUBLISHABLE_KEY")!;
  const SERVICE = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;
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

  try {
    if (action === "signup") {
      const n = normPhone(body.phone);
      if (!n) return json({ error: "اكتب رقم موبايل مصري صح (01xxxxxxxxx)" }, 400);
      const password = String(body.password || "");
      if (password.length < 6) return json({ error: "الباسورد لازم 6 حروف على الأقل" }, 400);
      const office = String(body.office || "").trim();
      const fullName = String(body.full_name || "").trim();

      const { data: dup } = await admin
        .from("profiles")
        .select("id")
        .eq("phone", canon(n))
        .maybeSingle();
      if (dup) return json({ error: "الرقم ده متسجل بالفعل، سجّل دخول" }, 409);

      const { data: created, error } = await admin.auth.admin.createUser({
        email: phoneEmail(n),
        password,
        email_confirm: true,
        user_metadata: { phone: canon(n), full_name: fullName, office },
      });
      if (error) {
        const msg = /already|registered|exists/i.test(error.message)
          ? "الرقم ده متسجل بالفعل، سجّل دخول"
          : error.message;
        return json({ error: msg }, 400);
      }
      return json({ ok: true, user_id: created.user?.id, phone: canon(n) });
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

    const { data: mem } = await admin
      .from("office_members")
      .select("office_id, role")
      .eq("user_id", caller.id)
      .maybeSingle();
    if (!mem || mem.role !== "owner") return json({ error: "الإجراء ده لصاحب المكتب بس" }, 403);

    if (action === "add-member") {
      const n = normPhone(body.phone);
      if (!n) return json({ error: "اكتب رقم موبايل مصري صح (01xxxxxxxxx)" }, 400);
      const password = String(body.password || "");
      if (password.length < 6) return json({ error: "الباسورد لازم 6 حروف على الأقل" }, 400);
      const role = String(body.role || "");
      if (!ROLES.includes(role)) return json({ error: "الدور غير معروف" }, 400);
      const fullName = String(body.full_name || "").trim();

      const { data: dup } = await admin
        .from("profiles")
        .select("id")
        .eq("phone", canon(n))
        .maybeSingle();
      if (dup) return json({ error: "الرقم ده متسجل بالفعل ومش في مكتبك" }, 409);

      const em = phoneEmail(n);
      const { error: invErr } = await admin
        .from("office_invites")
        .insert({ office_id: mem.office_id, email: em, role, invited_by: caller.id });
      if (invErr) {
        if (invErr.code === "23505") return json({ error: "الرقم ده متدعى قبل كده" }, 409);
        return json({ error: "مش قادر أجهز الإضافة: " + invErr.message }, 500);
      }

      const { data: created, error } = await admin.auth.admin.createUser({
        email: em,
        password,
        email_confirm: true,
        user_metadata: { phone: canon(n), full_name: fullName },
      });
      if (error) {
        await admin.from("office_invites").delete().eq("email", em);
        const msg = /already|registered|exists/i.test(error.message)
          ? "الرقم ده متسجل بالفعل"
          : error.message;
        return json({ error: msg }, 400);
      }
      const newId = created.user?.id;
      await admin
        .from("office_members")
        .upsert({ office_id: mem.office_id, user_id: newId, role }, { onConflict: "office_id,user_id" });
      await admin.from("office_invites").delete().eq("email", em);
      return json({ ok: true, user_id: newId, phone: canon(n), role });
    }

    if (action === "reset-password") {
      const password = String(body.password || "");
      if (password.length < 6) return json({ error: "الباسورد لازم 6 حروف على الأقل" }, 400);
      const target = String(body.user_id || "");
      if (!target) return json({ error: "العضو مش محدد" }, 400);
      const { data: tm } = await admin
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
