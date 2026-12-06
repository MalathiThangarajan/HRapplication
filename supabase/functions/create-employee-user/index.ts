import { createClient } from 'https://esm.sh/@supabase/supabase-js@2';
import { corsHeaders, jsonResponse } from '../_shared/cors.ts';

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') {
    return new Response('ok', { headers: corsHeaders });
  }

  try {
    const authHeader = req.headers.get('Authorization');
    if (!authHeader) {
      return jsonResponse({ error: 'Missing Authorization header' }, 401);
    }

    const supabaseUrl = Deno.env.get('SUPABASE_URL') ?? '';
    const supabaseAnonKey = Deno.env.get('SUPABASE_ANON_KEY') ?? '';
    const serviceRoleKey = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY') ?? '';

    const userClient = createClient(supabaseUrl, supabaseAnonKey, {
      global: { headers: { Authorization: authHeader } },
    });

    const { data: { user }, error: userError } = await userClient.auth.getUser();
    if (userError || !user) {
      return jsonResponse({ error: 'Unauthorized' }, 401);
    }

    const adminClient = createClient(supabaseUrl, serviceRoleKey);
    const { data: roleRow } = await adminClient
      .from('user_roles')
      .select('role')
      .eq('user_id', user.id)
      .maybeSingle();

    if (roleRow?.role !== 'hr_admin') {
      return jsonResponse({ error: 'Forbidden: HR Admin role required' }, 403);
    }

    const { email, fullName, password, role = 'employee', employeeId } = await req.json();
    if (!email || !fullName) {
      return jsonResponse({ error: 'email and fullName are required' }, 400);
    }

    const assignedRole = role === 'hr_admin' ? 'hr_admin' : 'employee';

    let createdUserId: string | null = null;
    if (password && typeof password === 'string' && password.length >= 8) {
      const { data: created, error: createErr } = await adminClient.auth.admin.createUser({
        email: email.toLowerCase().trim(),
        password,
        email_confirm: true,
        user_metadata: { full_name: fullName },
      });
      if (createErr) {
        return jsonResponse({ error: createErr.message }, 400);
      }
      createdUserId = created.user.id;
    } else {
      const { data: invited, error: inviteErr } = await adminClient.auth.admin.inviteUserByEmail(
        email.toLowerCase().trim(),
        { data: { full_name: fullName } }
      );
      if (inviteErr) {
        return jsonResponse({ error: inviteErr.message }, 400);
      }
      createdUserId = invited.user.id;
    }

    if (createdUserId) {
      await adminClient.from('user_roles').upsert(
        { user_id: createdUserId, role: assignedRole, assigned_by: user.id },
        { onConflict: 'user_id' }
      );

      if (employeeId) {
        await adminClient
          .from('employees')
          .update({ user_id: createdUserId })
          .eq('id', employeeId);
      }
    }

    return jsonResponse({ ok: true, userId: createdUserId, role: assignedRole });
  } catch (err) {
    console.error('create-employee-user error:', err);
    return jsonResponse({ ok: false, error: 'Failed to provision user account' }, 500);
  }
});
