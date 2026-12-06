import { AlertTriangle, Database, KeyRound, Mail, Terminal } from 'lucide-react';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Badge } from '@/components/ui/badge';
import { supabaseConfigStatus } from '@/lib/supabase';

export function SetupRequiredPage() {
  return (
    <div className="min-h-screen bg-slate-50 px-4 py-12">
      <div className="mx-auto max-w-3xl space-y-6">
        <div className="flex items-center gap-3">
          <div className="flex h-11 w-11 items-center justify-center rounded-xl bg-slate-900 text-white font-bold text-lg">
            N
          </div>
          <div>
            <h1 className="text-2xl font-bold text-slate-900">NexusHR — Supabase Setup Required</h1>
            <p className="text-sm text-slate-500">
              Application code, SQL migrations, and Edge Functions are ready. Connect your Supabase project to activate live authentication and database operations.
            </p>
          </div>
        </div>

        <Card className="border-amber-200 bg-amber-50/40">
          <CardHeader className="pb-3">
            <div className="flex items-center gap-2">
              <AlertTriangle className="h-5 w-5 text-amber-600" />
              <CardTitle>Missing Environment Credentials</CardTitle>
            </div>
            <CardDescription className="text-amber-900/80">
              Database is not connected yet. No simulated data is shown to avoid masking real setup status.
            </CardDescription>
          </CardHeader>
          <CardContent className="flex flex-wrap gap-3">
            <Badge variant={supabaseConfigStatus.hasUrl ? 'success' : 'destructive'}>
              VITE_SUPABASE_URL: {supabaseConfigStatus.hasUrl ? 'Configured' : 'Missing'}
            </Badge>
            <Badge variant={supabaseConfigStatus.hasAnonKey ? 'success' : 'destructive'}>
              VITE_SUPABASE_ANON_KEY: {supabaseConfigStatus.hasAnonKey ? 'Configured' : 'Missing'}
            </Badge>
          </CardContent>
        </Card>

        <div className="grid gap-4 md:grid-cols-2">
          <Card>
            <CardHeader>
              <div className="flex items-center gap-2 text-blue-900">
                <KeyRound className="h-4 w-4" />
                <CardTitle>1. Create .env File</CardTitle>
              </div>
            </CardHeader>
            <CardContent className="space-y-2 text-sm text-slate-600">
              <p>Copy <code className="rounded bg-slate-100 px-1.5 py-0.5 text-xs">.env.example</code> to <code className="rounded bg-slate-100 px-1.5 py-0.5 text-xs">.env</code> in the project root:</p>
              <pre className="overflow-x-auto rounded-lg bg-slate-900 p-3 text-xs text-slate-100">
{`VITE_SUPABASE_URL=https://YOUR_PROJECT.supabase.co
VITE_SUPABASE_ANON_KEY=your_supabase_anon_key`}
              </pre>
            </CardContent>
          </Card>

          <Card>
            <CardHeader>
              <div className="flex items-center gap-2 text-blue-900">
                <Database className="h-4 w-4" />
                <CardTitle>2. Run SQL Migrations</CardTitle>
              </div>
            </CardHeader>
            <CardContent className="space-y-2 text-sm text-slate-600">
              <p>Run the 3 migration files in order inside your Supabase SQL Editor:</p>
              <ul className="list-disc pl-5 text-xs space-y-1 text-slate-700">
                <li><code>supabase/migrations/00001_initial_schema.sql</code></li>
                <li><code>supabase/migrations/00002_rls_and_storage.sql</code></li>
                <li><code>supabase/migrations/00003_seed_defaults.sql</code></li>
              </ul>
            </CardContent>
          </Card>

          <Card>
            <CardHeader>
              <div className="flex items-center gap-2 text-blue-900">
                <Mail className="h-4 w-4" />
                <CardTitle>3. Deploy Edge Functions &amp; Resend</CardTitle>
              </div>
            </CardHeader>
            <CardContent className="space-y-2 text-sm text-slate-600">
              <p>Set server-side secrets (never in frontend <code className="rounded bg-slate-100 px-1 py-0.5 text-xs">.env</code>):</p>
              <pre className="overflow-x-auto rounded-lg bg-slate-900 p-3 text-xs text-slate-100">
{`supabase secrets set RESEND_API_KEY=re_...
supabase secrets set RESEND_FROM_EMAIL="NexusHR <hr@yourdomain.com>"
supabase functions deploy`}
              </pre>
            </CardContent>
          </Card>

          <Card>
            <CardHeader>
              <div className="flex items-center gap-2 text-blue-900">
                <Terminal className="h-4 w-4" />
                <CardTitle>4. Provision HR Admin &amp; Restart</CardTitle>
              </div>
            </CardHeader>
            <CardContent className="space-y-2 text-sm text-slate-600">
              <p>
                Create your Employee and HR Admin users in Supabase Auth, assign the <code className="rounded bg-slate-100 px-1 py-0.5 text-xs">hr_admin</code> role via the SQL snippet in <code className="rounded bg-slate-100 px-1 py-0.5 text-xs">00003_seed_defaults.sql</code>, and restart <code className="rounded bg-slate-100 px-1 py-0.5 text-xs">npm run dev</code>.
              </p>
            </CardContent>
          </Card>
        </div>
      </div>
    </div>
  );
}
