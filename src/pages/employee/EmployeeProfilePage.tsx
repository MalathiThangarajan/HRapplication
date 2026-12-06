
import { useEffect, useState } from 'react';
import type { FormEvent, ChangeEvent } from 'react';
import { Link } from 'react-router-dom';
import {
  Lock,
  ShieldAlert,
  ShieldCheck,
  Upload,
  UserCircle,
} from 'lucide-react';
import { toast } from 'sonner';

import { useAuth } from '@/context/AuthContext';
import { authService } from '@/services/authService';
import { employeeService } from '@/services/employeeService';

import { formatCurrency, formatDate } from '@/utils/formatters';

import { EmploymentStatusBadge } from '@/components/common/StatusBadge';
import { ConfirmDialog } from '@/components/common/ConfirmDialog';

import { Button } from '@/components/ui/button';
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Textarea } from '@/components/ui/textarea';
import { Badge } from '@/components/ui/badge';

export function EmployeeProfilePage() {
  const {
    user,
    role,
    profile,
    employee,
    companySettings,
    mfaStatus,
    refreshUserContext,
    refreshMfaStatus,
  } = useAuth();

  const [phone, setPhone] = useState(
    employee?.phone || profile?.phone || ''
  );

  const [address, setAddress] = useState(
    employee?.address || profile?.address || ''
  );

  const [emergencyName, setEmergencyName] = useState(
    profile?.emergency_contact_name || ''
  );

  const [emergencyPhone, setEmergencyPhone] = useState(
    profile?.emergency_contact_phone || ''
  );

  const [managerInfo, setManagerInfo] = useState<{
    full_name: string;
    designation: string;
  } | null>(null);

  const [saving, setSaving] = useState(false);
  const [uploadingPhoto, setUploadingPhoto] = useState(false);
  const [disableMfaOpen, setDisableMfaOpen] = useState(false);
  const [disablingMfa, setDisablingMfa] = useState(false);

  // Keep editable fields synchronized with the latest profile data.
  useEffect(() => {
    setPhone(employee?.phone || profile?.phone || '');
    setAddress(employee?.address || profile?.address || '');
    setEmergencyName(profile?.emergency_contact_name || '');
    setEmergencyPhone(profile?.emergency_contact_phone || '');
  }, [employee, profile]);

  // Load reporting manager information.
  useEffect(() => {
    let active = true;

    employeeService
      .getMyManagerInfo()
      .then((result) => {
        if (active) {
          setManagerInfo(result);
        }
      })
      .catch(() => {
        if (active) {
          setManagerInfo(null);
        }
      });

    return () => {
      active = false;
    };
  }, []);

  // Save personal contact information.
  const handleSavePersonal = async (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault();

    if (!employee) {
      toast.error('Your employee profile is not linked yet');
      return;
    }

    setSaving(true);

    try {
      await employeeService.updateSelfProfile({
        phone,
        address,
        emergency_contact_name: emergencyName,
        emergency_contact_phone: emergencyPhone,
      });

      await refreshUserContext();

      toast.success('Personal contact details updated');
    } catch (err) {
      toast.error(
        err instanceof Error
          ? err.message
          : 'Failed to update profile'
      );
    } finally {
      setSaving(false);
    }
  };

  // Upload profile photo.
  const handleAvatarChange = async (
    e: ChangeEvent<HTMLInputElement>
  ) => {
    const file = e.target.files?.[0];

    if (!file || !user) return;

    const allowedTypes = [
      'image/png',
      'image/jpeg',
      'image/webp',
    ];

    if (!allowedTypes.includes(file.type)) {
      toast.error('Please upload a PNG, JPG, or WEBP image');
      e.target.value = '';
      return;
    }

    if (file.size > 2 * 1024 * 1024) {
      toast.error('Profile photo must be smaller than 2MB');
      e.target.value = '';
      return;
    }

    setUploadingPhoto(true);

    try {
      const publicUrl = await employeeService.uploadAvatar(
        user.id,
        file
      );

      await employeeService.updateSelfProfile({
        avatar_url: publicUrl,
      });

      await refreshUserContext();

      toast.success('Profile photo updated');
    } catch (err) {
      toast.error(
        err instanceof Error
          ? err.message
          : 'Photo upload failed'
      );
    } finally {
      setUploadingPhoto(false);
      e.target.value = '';
    }
  };

  // Disable TOTP MFA.
  const handleDisableMfa = async () => {
    const factor = mfaStatus.verifiedFactors[0];

    if (!factor) {
      toast.error('No verified authenticator factor was found');
      return;
    }

    setDisablingMfa(true);

    try {
      await authService.unenrollFactor(factor.id);

      await refreshMfaStatus();

      toast.success('2FA has been disabled for your account');

      setDisableMfaOpen(false);
    } catch (err) {
      toast.error(
        err instanceof Error
          ? err.message
          : 'Could not disable 2FA'
      );
    } finally {
      setDisablingMfa(false);
    }
  };

  const currency = companySettings?.currency_symbol || '$';

  const avatarUrl =
    employee?.profile_photo_url || profile?.avatar_url;

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-bold tracking-tight text-slate-900">
          My Profile &amp; Security
        </h1>

        <p className="text-sm text-slate-500">
          Update permitted contact details and manage Two-Factor
          Authentication (TOTP 2FA).
        </p>
      </div>

      <div className="grid gap-6 lg:grid-cols-3">
        {/* Left: Read-only Employment Record */}
        <Card className="lg:col-span-1">
          <CardHeader>
            <CardTitle className="flex items-center gap-2">
              <UserCircle className="h-5 w-5 text-blue-900" />
              Employment Record
            </CardTitle>

            <CardDescription>
              Protected fields managed only by HR
            </CardDescription>
          </CardHeader>

          <CardContent className="space-y-4 text-sm">
            <div className="flex items-center gap-4">
              {avatarUrl ? (
                <img
                  src={avatarUrl}
                  alt="Profile"
                  className="h-16 w-16 rounded-full border border-slate-200 object-cover"
                />
              ) : (
                <div className="flex h-16 w-16 items-center justify-center rounded-full bg-slate-900 text-lg font-bold text-white">
                  {(employee?.full_name ||
                    profile?.full_name ||
                    'U')[0]}
                </div>
              )}

              <div>
                <label className="inline-flex cursor-pointer items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50">
                  <Upload className="h-3.5 w-3.5" />

                  {uploadingPhoto ? 'Uploading...' : 'Change Photo'}

                  <input
                    type="file"
                    accept="image/png,image/jpeg,image/webp"
                    className="hidden"
                    onChange={handleAvatarChange}
                    disabled={uploadingPhoto || !user}
                  />
                </label>
              </div>
            </div>

            <div className="space-y-3 border-t border-slate-100 pt-4">
              <div className="flex justify-between">
                <span className="text-slate-500">Employee ID</span>

                <span className="font-mono font-semibold text-slate-900">
                  {employee?.employee_code || 'N/A'}
                </span>
              </div>

              <div className="flex justify-between">
                <span className="text-slate-500">Full Name</span>

                <span className="font-semibold text-slate-900">
                  {employee?.full_name || profile?.full_name || 'N/A'}
                </span>
              </div>

              <div className="flex justify-between">
                <span className="text-slate-500">Email</span>

                <span className="text-slate-800">
                  {employee?.email || user?.email || 'N/A'}
                </span>
              </div>

              <div className="flex justify-between">
                <span className="text-slate-500">Role</span>

                <Badge variant="navy">
                  {role === 'hr_admin' ? 'HR Admin' : 'Employee'}
                </Badge>
              </div>

              {employee && (
                <>
                  <div className="flex justify-between">
                    <span className="text-slate-500">
                      Department
                    </span>

                    <span className="font-medium text-slate-900">
                      {employee.department?.name || 'General'}
                    </span>
                  </div>

                  <div className="flex justify-between">
                    <span className="text-slate-500">
                      Designation
                    </span>

                    <span className="font-medium text-slate-900">
                      {employee.designation}
                    </span>
                  </div>

                  <div className="flex justify-between">
                    <span className="text-slate-500">
                      Date of Joining
                    </span>

                    <span className="text-slate-800">
                      {formatDate(employee.date_of_joining)}
                    </span>
                  </div>

                  <div className="flex justify-between">
                    <span className="text-slate-500">
                      Reporting Manager
                    </span>

                    <span className="text-slate-800">
                      {managerInfo?.full_name || '—'}
                    </span>
                  </div>

                  <div className="flex justify-between">
                    <span className="text-slate-500">Status</span>

                    <EmploymentStatusBadge
                      status={employee.employment_status}
                    />
                  </div>

                  <div className="flex justify-between">
                    <span className="text-slate-500">
                      Base Salary
                    </span>

                    <span className="font-semibold text-slate-900">
                      {formatCurrency(
                        employee.base_salary,
                        currency
                      )}
                    </span>
                  </div>
                </>
              )}
            </div>

            <div className="flex items-center gap-2 rounded-lg bg-slate-50 p-3 text-xs text-slate-500">
              <Lock className="h-3.5 w-3.5 shrink-0" />

              Salary, role, department, and employment status are
              locked by database RLS.
            </div>
          </CardContent>
        </Card>

        {/* Right: Personal Details and MFA */}
        <div className="space-y-6 lg:col-span-2">
          {/* Personal Contact Information */}
          <Card>
            <CardHeader>
              <CardTitle>
                Personal Contact Information
              </CardTitle>

              <CardDescription>
                You may keep your phone number, residential address,
                and emergency contact up to date.
              </CardDescription>
            </CardHeader>

            <CardContent>
              <form
                onSubmit={handleSavePersonal}
                className="space-y-4"
              >
                <div className="grid gap-4 sm:grid-cols-2">
                  <div className="space-y-1.5">
                    <Label htmlFor="phone">
                      Phone Number
                    </Label>

                    <Input
                      id="phone"
                      value={phone}
                      onChange={(e) => setPhone(e.target.value)}
                      placeholder="+1 (555) 000-0000"
                    />
                  </div>

                  <div className="space-y-1.5">
                    <Label htmlFor="emergency_name">
                      Emergency Contact Name
                    </Label>

                    <Input
                      id="emergency_name"
                      value={emergencyName}
                      onChange={(e) =>
                        setEmergencyName(e.target.value)
                      }
                      placeholder="Full name"
                    />
                  </div>
                </div>

                <div className="grid gap-4 sm:grid-cols-2">
                  <div className="space-y-1.5">
                    <Label htmlFor="emergency_phone">
                      Emergency Contact Phone
                    </Label>

                    <Input
                      id="emergency_phone"
                      value={emergencyPhone}
                      onChange={(e) =>
                        setEmergencyPhone(e.target.value)
                      }
                      placeholder="+1 (555) 111-2222"
                    />
                  </div>
                </div>

                <div className="space-y-1.5">
                  <Label htmlFor="address">
                    Residential Address
                  </Label>

                  <Textarea
                    id="address"
                    value={address}
                    onChange={(e) => setAddress(e.target.value)}
                    placeholder="Street, City, State, Postal Code"
                  />
                </div>

                <div className="flex justify-end">
                  <Button
                    type="submit"
                    variant="primary"
                    disabled={saving || !employee}
                  >
                    {saving
                      ? 'Saving Changes...'
                      : 'Save Contact Information'}
                  </Button>
                </div>
              </form>
            </CardContent>
          </Card>

          {/* Two-Factor Authentication */}
          <Card>
            <CardHeader>
              <div className="flex items-center justify-between">
                <div className="flex items-center gap-2">
                  <ShieldCheck className="h-5 w-5 text-blue-900" />

                  <CardTitle>
                    Two-Factor Authentication (TOTP 2FA)
                  </CardTitle>
                </div>

                <Badge
                  variant={
                    mfaStatus.hasVerifiedTotp
                      ? 'success'
                      : 'warning'
                  }
                >
                  {mfaStatus.hasVerifiedTotp
                    ? 'Enabled'
                    : 'Not Configured'}
                </Badge>
              </div>

              <CardDescription>
                Protect your account with an authenticator app
                (Google Authenticator, 1Password, Authy).

                {role === 'hr_admin' &&
                  ' Mandatory for all HR Admin accounts.'}
              </CardDescription>
            </CardHeader>

            <CardContent className="space-y-4">
              {mfaStatus.hasVerifiedTotp ? (
                <div className="flex flex-col gap-3 rounded-xl border border-emerald-200 bg-emerald-50/50 p-4 sm:flex-row sm:items-center sm:justify-between">
                  <div className="text-sm text-emerald-950">
                    <p className="font-semibold">
                      Authenticator App Active
                    </p>

                    <p className="text-xs text-emerald-800">
                      Your account requires a 6-digit TOTP
                      verification code on sign-in.
                    </p>
                  </div>

                  {role !== 'hr_admin' ? (
                    <Button
                      variant="outline"
                      size="sm"
                      onClick={() => setDisableMfaOpen(true)}
                    >
                      Disable 2FA
                    </Button>
                  ) : (
                    <Badge variant="navy">
                      Required for HR Admin
                    </Badge>
                  )}
                </div>
              ) : (
                <div className="flex flex-col gap-3 rounded-xl border border-amber-200 bg-amber-50/50 p-4 sm:flex-row sm:items-center sm:justify-between">
                  <div className="flex items-start gap-2.5 text-sm text-amber-950">
                    <ShieldAlert className="mt-0.5 h-4 w-4 shrink-0 text-amber-600" />

                    <div>
                      <p className="font-semibold">
                        2FA is currently disabled
                      </p>

                      <p className="text-xs text-amber-800">
                        Enable TOTP two-factor authentication to
                        strengthen account security.
                      </p>
                    </div>
                  </div>

                  <Button
                    asChild
                    variant="primary"
                    size="sm"
                  >
                    <Link to="/mfa-setup">
                      Enable 2FA Now
                    </Link>
                  </Button>
                </div>
              )}
            </CardContent>
          </Card>
        </div>
      </div>

      {/* Disable MFA Confirmation */}
      <ConfirmDialog
        open={disableMfaOpen}
        onOpenChange={setDisableMfaOpen}
        title="Disable Two-Factor Authentication?"
        description="Your account will only require email and password on sign-in. You can re-enable 2FA anytime."
        confirmLabel="Disable 2FA"
        variant="destructive"
        loading={disablingMfa}
        onConfirm={handleDisableMfa}
      />
    </div>
  );
}
