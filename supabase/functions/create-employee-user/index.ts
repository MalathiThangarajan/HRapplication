
import { createClient } from 'https://esm.sh/@supabase/supabase-js@2';
import { corsHeaders, jsonResponse } from '../_shared/cors.ts';

Deno.serve(async (req: Request) => {
  if (req.method === 'OPTIONS') {
    return new Response('ok', { headers: corsHeaders });
  }

  if (req.method !== 'POST') {
    return jsonResponse({ error: 'Method not allowed' }, 405);
  }

  let adminClient: ReturnType<typeof createClient> | null = null;
  let createdUserId: string | null = null;

  try {
    // 1. Validate request authorization
    const authHeader = req.headers.get('Authorization');

    if (!authHeader) {
      return jsonResponse(
        { error: 'Missing Authorization header' },
        401
      );
    }

    // 2. Read Supabase environment variables
    const supabaseUrl = Deno.env.get('SUPABASE_URL') ?? '';
    const supabaseAnonKey = Deno.env.get('SUPABASE_ANON_KEY') ?? '';
    const serviceRoleKey = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY') ?? '';

    if (!supabaseUrl || !supabaseAnonKey || !serviceRoleKey) {
      console.error('Missing Supabase environment variables');

      return jsonResponse(
        { error: 'Server configuration error' },
        500
      );
    }

    // 3. Verify the currently logged-in user
    const userClient = createClient(
      supabaseUrl,
      supabaseAnonKey,
      {
        global: {
          headers: {
            Authorization: authHeader,
          },
        },
        auth: {
          autoRefreshToken: false,
          persistSession: false,
        },
      }
    );

    const {
      data: { user },
      error: userError,
    } = await userClient.auth.getUser();

    if (userError || !user) {
      return jsonResponse(
        { error: 'Unauthorized. Please log in again.' },
        401
      );
    }

    // 4. Create secure Admin client
    adminClient = createClient(
      supabaseUrl,
      serviceRoleKey,
      {
        auth: {
          autoRefreshToken: false,
          persistSession: false,
        },
      }
    );

    // 5. Verify HR Admin role
    const { data: roleRow, error: roleError } =
      await adminClient
        .from('user_roles')
        .select('role')
        .eq('user_id', user.id)
        .maybeSingle();

    if (roleError) {
      console.error('Role verification failed:', roleError.message);

      return jsonResponse(
        { error: 'Unable to verify HR Admin permissions' },
        500
      );
    }

    if (roleRow?.role !== 'hr_admin') {
      return jsonResponse(
        { error: 'Forbidden: HR Admin access required' },
        403
      );
    }

    // 6. Validate request body
    const body = await req.json();

    const {
      email,
      fullName,
      password,
      employeeId,
    } = body;

    if (
      typeof email !== 'string' ||
      !email.trim() ||
      typeof fullName !== 'string' ||
      !fullName.trim() ||
      typeof employeeId !== 'string' ||
      !employeeId.trim()
    ) {
      return jsonResponse(
        {
          error: 'Valid email, fullName and employeeId are required',
        },
        400
      );
    }

    if (
      password !== undefined &&
      password !== null &&
      (typeof password !== 'string' || password.length < 8)
    ) {
      return jsonResponse(
        { error: 'Password must contain at least 8 characters' },
        400
      );
    }

    const normalizedEmail = email.trim().toLowerCase();
    const normalizedName = fullName.trim();

    // 7. Verify the existing employee record
    const { data: employee, error: employeeError } =
      await adminClient
        .from('employees')
        .select('id, user_id, email, full_name')
        .eq('id', employeeId)
        .maybeSingle();

    if (employeeError) {
      console.error('Employee lookup failed:', employeeError.message);

      return jsonResponse(
        { error: 'Unable to verify employee record' },
        500
      );
    }

    if (!employee) {
      return jsonResponse(
        { error: 'Employee record not found' },
        404
      );
    }

    if (employee.user_id) {
      return jsonResponse(
        { error: 'This employee already has a linked login account' },
        409
      );
    }

    if (employee.email?.trim().toLowerCase() !== normalizedEmail) {
      return jsonResponse(
        { error: 'Employee email does not match the employee record' },
        400
      );
    }

    // 8. Create Auth account or send invitation
    if (password) {
      const { data: created, error: createError } =
        await adminClient.auth.admin.createUser({
          email: normalizedEmail,
          password,
          email_confirm: true,
          user_metadata: {
            full_name: normalizedName,
          },
        });

      if (createError || !created.user) {
        console.error(
          'Auth account creation failed:',
          createError?.message
        );

        return jsonResponse(
          {
            error: createError?.message ?? 'Failed to create Auth account',
          },
          400
        );
      }

      createdUserId = created.user.id;
    } else {
      const { data: invited, error: inviteError } =
        await adminClient.auth.admin.inviteUserByEmail(
          normalizedEmail,
          {
            data: {
              full_name: normalizedName,
            },
          }
        );

      if (inviteError || !invited.user) {
        console.error(
          'Employee invitation failed:',
          inviteError?.message
        );

        return jsonResponse(
          {
            error: inviteError?.message ?? 'Failed to send employee invitation',
          },
          400
        );
      }

      createdUserId = invited.user.id;
    }

    // 9. Assign employee role
    const { error: roleInsertError } = await adminClient
      .from('user_roles')
      .upsert(
        {
          user_id: createdUserId,
          role: 'employee',
          assigned_by: user.id,
        },
        {
          onConflict: 'user_id',
        }
      );

    if (roleInsertError) {
      console.error(
        'Employee role assignment failed:',
        roleInsertError.message
      );

      throw new Error('Failed to assign employee application role');
    }

    // 10. Link Auth account with employee record
    const { data: linkedEmployee, error: linkError } =
      await adminClient
        .from('employees')
        .update({
          user_id: createdUserId,
        })
        .eq('id', employeeId)
        .is('user_id', null)
        .select('id')
        .maybeSingle();

    if (linkError || !linkedEmployee) {
      console.error(
        'Employee linking failed:',
        linkError?.message ?? 'Employee record was not updated'
      );

      throw new Error('Failed to link Auth account to employee record');
    }

    // 11. Return successful response
    return jsonResponse(
      {
        ok: true,
        userId: createdUserId,
        role: 'employee',
        message: password
          ? 'Employee login account created successfully'
          : 'Employee account created and invitation requested successfully',
      },
      200
    );

  } catch (err) {
    console.error('create-employee-user error:', err);

    // 12. Clean up partially created records
    if (createdUserId && adminClient) {
      const { error: roleCleanupError } = await adminClient
        .from('user_roles')
        .delete()
        .eq('user_id', createdUserId);

      if (roleCleanupError) {
        console.error(
          'Role cleanup failed:',
          roleCleanupError.message
        );
      }

      const { error: cleanupError } =
        await adminClient.auth.admin.deleteUser(createdUserId);

      if (cleanupError) {
        console.error(
          'Auth cleanup failed:',
          cleanupError.message
        );
      }
    }

    return jsonResponse(
      {
        ok: false,
        error: err instanceof Error
          ? err.message
          : 'Failed to provision employee account',
      },
      500
    );
  }
});
