import { useState, useRef, useMemo } from 'react'
import type { User, UserRole } from '../../types'
import { store } from '../../lib/store'
import {
  parseTeamCsvContent,
  getSampleTeamCsv,
  type TeamCsvAnalysis,
} from '../../lib/teamCsvParser'
import { formatRoleLabel } from '../../lib/rbac'
import { ReadinessPanel } from './ReadinessPanel'
import { ModalShell } from '../ui/ModalShell'
import { ConfirmDialog } from '../ui/ConfirmDialog'
import type { ToastType } from '../ui/Toast'
import {
  Shield,
  Upload,
  UserPlus,
  Download,
  Trash2,
  KeyRound,
  Copy,
  Check,
  AlertCircle,
  CheckCircle2,
  Search,
  X,
} from 'lucide-react'

const ROLE_BADGE_MAP: Record<UserRole, string> = {
  administrator:
    'border-amber-200/90 bg-amber-50 text-amber-900 dark:border-amber-800/70 dark:bg-amber-950/40 dark:text-amber-300',
  marketing_lead:
    'border-emerald-200/90 bg-emerald-50 text-emerald-800 dark:border-emerald-800/70 dark:bg-emerald-950/40 dark:text-emerald-300',
  marketing_intern:
    'border-slate-200 bg-slate-100 text-slate-700 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-300',
}

interface UserManagementProps {
  users: User[]
  currentUserId?: string
  onToast?: (type: ToastType, text: string) => void
}

export function UserManagement({ users, currentUserId, onToast }: UserManagementProps) {
  const [searchTerm, setSearchTerm] = useState('')
  const [isCsvModalOpen, setIsCsvModalOpen] = useState(false)
  const [isAddModalOpen, setIsAddModalOpen] = useState(false)
  const [deleteTarget, setDeleteTarget] = useState<User | null>(null)
  const [resetTarget, setResetTarget] = useState<User | null>(null)
  const [resettingPassword, setResettingPassword] = useState(false)
  const [copiedCredential, setCopiedCredential] = useState<string | null>(null)

  const [newEmail, setNewEmail] = useState('')
  const [newName, setNewName] = useState('')
  const [newRole, setNewRole] = useState<UserRole>('marketing_intern')
  const [newPassword, setNewPassword] = useState('')
  const [savingMember, setSavingMember] = useState(false)
  const [addError, setAddError] = useState<string | null>(null)
  const [createdCredentials, setCreatedCredentials] = useState<
    Array<{ email: string; role: UserRole; temporary_password: string }>
  >([])

  const [csvRawText, setCsvRawText] = useState('')
  const [csvAnalysis, setCsvAnalysis] = useState<TeamCsvAnalysis | null>(null)
  const [importingCsv, setImportingCsv] = useState(false)
  const fileInputRef = useRef<HTMLInputElement | null>(null)
  const isApiMode = store.isApiMode()

  const adminCount = useMemo(
    () => users.filter((u) => u.role === 'administrator').length,
    [users]
  )

  const filteredUsers = useMemo(() => {
    const q = searchTerm.trim().toLowerCase()
    if (!q) return users
    return users.filter(
      (u) =>
        u.full_name.toLowerCase().includes(q) ||
        u.email.toLowerCase().includes(q) ||
        formatRoleLabel(u.role).toLowerCase().includes(q)
    )
  }, [users, searchTerm])

  const handleRoleChange = (user: User, newRoleVal: UserRole) => {
    const res = store.updateUserRole(user.id, newRoleVal)
    if (!res.success) {
      onToast?.('error', res.error || 'Unable to update role.')
      return
    }
    onToast?.('info', `Updated ${user.full_name}'s role to ${formatRoleLabel(newRoleVal)}.`)
  }

  const handleRequestDeleteUser = (user: User) => {
    if (user.role === 'administrator' && adminCount <= 1) {
      onToast?.('error', 'Cannot remove the last administrator account.')
      return
    }
    setDeleteTarget(user)
  }

  const handleConfirmResetPassword = async () => {
    if (!resetTarget || resettingPassword) return
    setResettingPassword(true)
    try {
      const res = await store.resetUserPasswordAsync(resetTarget.id)
      if (!res.success) {
        onToast?.('error', res.error || 'Failed to reset password.')
        setResetTarget(null)
        return
      }
      if (res.temporaryPassword) {
        setCreatedCredentials((prev) => [
          {
            email: resetTarget.email,
            role: resetTarget.role,
            temporary_password: res.temporaryPassword!,
          },
          ...prev.filter((c) => c.email !== resetTarget.email),
        ])
      }
      onToast?.('success', `Reset password for ${resetTarget.full_name}.`)
      setResetTarget(null)
    } finally {
      setResettingPassword(false)
    }
  }

  const handleCopyCredential = async (email: string, password: string) => {
    try {
      await navigator.clipboard.writeText(password)
      setCopiedCredential(email)
      setTimeout(() => setCopiedCredential(null), 2000)
    } catch {
      onToast?.('error', 'Unable to copy to clipboard.')
    }
  }

  const handleConfirmDeleteUser = () => {
    if (!deleteTarget) return
    const res = store.deleteUser(deleteTarget.id)
    if (res.success) {
      onToast?.('info', `Removed ${deleteTarget.full_name}.`)
    } else {
      onToast?.('error', res.error || 'Failed to remove user.')
    }
    setDeleteTarget(null)
  }

  const handleAddSubmit = async (e: React.FormEvent) => {
    e.preventDefault()
    setAddError(null)

    if (!newEmail.trim()) {
      setAddError('Email address is required.')
      return
    }

    if (isApiMode && newPassword && newPassword.length < 8) {
      setAddError('Initial password must be at least 8 characters long.')
      return
    }

    if (!isApiMode) {
      const res = store.addUser({
        email: newEmail.trim(),
        full_name: newName.trim(),
        role: newRole,
      })

      if (!res.success) {
        setAddError(res.error || 'Failed to add user.')
        return
      }

      onToast?.('success', `Added ${res.user?.full_name}.`)
      setNewEmail('')
      setNewName('')
      setNewRole('marketing_intern')
      setIsAddModalOpen(false)
      return
    }

    setSavingMember(true)
    try {
      const res = await store.addUserAsync({
        email: newEmail.trim(),
        full_name: newName.trim(),
        role: newRole,
        ...(newPassword ? { password: newPassword } : {}),
      })

      if (!res.success) {
        setAddError(res.error || 'Failed to add user.')
        return
      }

      if (res.temporaryPassword) {
        setCreatedCredentials((prev) => [
          {
            email: res.user?.email || newEmail.trim(),
            role: res.user?.role || newRole,
            temporary_password: res.temporaryPassword!,
          },
          ...prev,
        ])
      }

      onToast?.('success', `Added ${res.user?.full_name || newEmail.trim()}.`)
      setNewEmail('')
      setNewName('')
      setNewPassword('')
      setNewRole('marketing_intern')
      setIsAddModalOpen(false)
    } finally {
      setSavingMember(false)
    }
  }

  const handleCsvTextChange = (text: string) => {
    setCsvRawText(text)
    if (text.trim()) {
      setCsvAnalysis(parseTeamCsvContent(text))
    } else {
      setCsvAnalysis(null)
    }
  }

  const handleFileUpload = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0]
    if (!file) return

    const reader = new FileReader()
    reader.onload = (event) => {
      const content = String(event.target?.result || '')
      handleCsvTextChange(content)
    }
    reader.readAsText(file)
  }

  const handleDownloadSample = () => {
    const sample = getSampleTeamCsv()
    const blob = new Blob([sample], { type: 'text/csv;charset=utf-8;' })
    const url = URL.createObjectURL(blob)
    const link = document.createElement('a')
    link.href = url
    link.download = 'team-roster-sample.csv'
    document.body.appendChild(link)
    link.click()
    document.body.removeChild(link)
    URL.revokeObjectURL(url)
  }

  const handleExecuteCsvImport = async () => {
    if (!csvAnalysis || csvAnalysis.validRows.length === 0) return

    if (!isApiMode) {
      const result = store.importUsers(csvAnalysis.validRows)
      onToast?.('success', `Import complete: ${result.imported} created, ${result.updated} updated.`)
      setIsCsvModalOpen(false)
      setCsvRawText('')
      setCsvAnalysis(null)
      return
    }

    setImportingCsv(true)
    try {
      const result = await store.importUsersAsync(csvAnalysis.validRows)
      if (result.error) {
        onToast?.('error', result.error)
        return
      }
      if (result.createdCredentials && result.createdCredentials.length > 0) {
        setCreatedCredentials((prev) => [
          ...result.createdCredentials!.map((c) => ({
            email: c.email,
            role: c.role,
            temporary_password: c.temporary_password,
          })),
          ...prev,
        ])
      }
      onToast?.('success', `Import complete: ${result.imported} created, ${result.updated} updated.`)
      setIsCsvModalOpen(false)
      setCsvRawText('')
      setCsvAnalysis(null)
    } finally {
      setImportingCsv(false)
    }
  }

  const inputClass =
    'w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs text-slate-900 focus:border-amber-500 focus:outline-none focus-visible:ring-2 focus-visible:ring-amber-400/70 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100'

  return (
    <div className="space-y-5">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div className="flex items-center gap-3">
          <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl border border-amber-400/30 bg-amber-400/15 text-amber-700 dark:text-amber-400">
            <Shield className="h-5 w-5" />
          </div>
          <div>
            <h2 className="text-lg font-bold tracking-tight text-slate-900 dark:text-white">
              Team & Role Management
            </h2>
            <p className="text-xs text-slate-500 dark:text-slate-400">
              Manage authorized team members, RBAC permissions, and outreach readiness.
            </p>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={handleDownloadSample}
            className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs font-medium text-slate-700 shadow-2xs transition hover:bg-slate-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-amber-400/70 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200 dark:hover:bg-slate-700"
            title="Download CSV template"
          >
            <Download className="h-3.5 w-3.5 text-slate-500 dark:text-slate-400" />
            <span>CSV Template</span>
          </button>

          <button
            type="button"
            onClick={() => setIsCsvModalOpen(true)}
            className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs font-medium text-slate-700 shadow-2xs transition hover:bg-slate-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-amber-400/70 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200 dark:hover:bg-slate-700"
          >
            <Upload className="h-3.5 w-3.5 text-slate-500 dark:text-slate-400" />
            <span>Import Team CSV</span>
          </button>

          <button
            type="button"
            onClick={() => setIsAddModalOpen(true)}
            className="inline-flex items-center gap-1.5 rounded-lg bg-amber-400 px-3.5 py-2 text-xs font-bold text-slate-950 shadow-xs transition hover:bg-amber-300 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-amber-400/70"
          >
            <UserPlus className="h-3.5 w-3.5" />
            <span>Add Member</span>
          </button>
        </div>
      </div>

      {createdCredentials.length > 0 && (
        <div className="rounded-xl border border-amber-300 bg-amber-50 p-4 text-xs text-amber-950 dark:border-amber-800/70 dark:bg-amber-950/40 dark:text-amber-200">
          <div className="flex items-center justify-between gap-2">
            <div className="font-semibold">
              One-Time Temporary Passwords (share securely with new team members)
            </div>
            <button
              type="button"
              onClick={() => setCreatedCredentials([])}
              className="rounded px-2 py-0.5 text-[11px] font-medium hover:bg-amber-200/70 dark:hover:bg-amber-900/60"
            >
              Dismiss
            </button>
          </div>
          <div className="mt-2 space-y-1 font-mono text-[11px]">
            {createdCredentials.map((cred) => (
              <div key={cred.email} className="flex flex-wrap items-center gap-2">
                <span className="font-semibold">{cred.email}</span>
                <span className="text-slate-600 dark:text-slate-400">({formatRoleLabel(cred.role)})</span>
                <span>→</span>
                <code className="rounded bg-white px-2 py-0.5 text-slate-900 dark:bg-slate-900 dark:text-amber-300">
                  {cred.temporary_password}
                </code>
                <button
                  type="button"
                  onClick={() => void handleCopyCredential(cred.email, cred.temporary_password)}
                  aria-label={`Copy temporary password for ${cred.email}`}
                  className="inline-flex items-center gap-1 rounded border border-amber-300/70 bg-white px-1.5 py-0.5 text-[10px] font-medium text-slate-700 hover:bg-amber-100 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-amber-400/70 dark:border-amber-800/70 dark:bg-slate-900 dark:text-slate-300 dark:hover:bg-amber-950/60"
                >
                  {copiedCredential === cred.email ? (
                    <>
                      <Check className="h-3 w-3 text-emerald-600 dark:text-emerald-400" />
                      Copied
                    </>
                  ) : (
                    <>
                      <Copy className="h-3 w-3" />
                      Copy
                    </>
                  )}
                </button>
              </div>
            ))}
          </div>
        </div>
      )}

      <ReadinessPanel isApiMode={isApiMode} onToast={onToast} />

      <div className="flex flex-wrap items-center justify-between gap-2.5">
        <div className="relative w-full max-w-sm">
          <Search className="pointer-events-none absolute left-3 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-slate-400" />
          <input
            type="text"
            value={searchTerm}
            onChange={(e) => setSearchTerm(e.target.value)}
            placeholder="Search team members by name, email, or role..."
            aria-label="Search team members"
            className="h-9 w-full rounded-lg border border-slate-300 bg-white pl-8.5 pr-8 text-xs text-slate-900 placeholder:text-slate-400 focus:border-amber-500 focus:outline-none focus-visible:ring-2 focus-visible:ring-amber-400/70 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100 dark:placeholder:text-slate-500"
          />
          {searchTerm && (
            <button
              type="button"
              onClick={() => setSearchTerm('')}
              aria-label="Clear team search"
              className="absolute right-2 top-1/2 -translate-y-1/2 rounded p-0.5 text-slate-400 hover:bg-slate-100 hover:text-slate-600 dark:hover:bg-slate-700 dark:hover:text-slate-200"
            >
              <X className="h-3.5 w-3.5" />
            </button>
          )}
        </div>

        <div className="text-[11px] font-medium tabular-nums text-slate-500 dark:text-slate-400">
          {searchTerm.trim()
            ? `${filteredUsers.length} of ${users.length} members`
            : `${users.length} ${users.length === 1 ? 'member' : 'members'}`}
        </div>
      </div>

      <div className="overflow-hidden rounded-xl border border-slate-200/90 bg-white shadow-2xs dark:border-slate-800 dark:bg-slate-900">
        <div className="overflow-x-auto">
          <table className="w-full min-w-[680px] text-left text-xs">
            <thead className="border-b border-slate-200/80 bg-slate-50/90 text-[11px] font-semibold uppercase tracking-wider text-slate-500 dark:border-slate-800 dark:bg-slate-800/70 dark:text-slate-400">
              <tr>
                <th className="px-4 py-2.5">Member</th>
                <th className="px-4 py-2.5">Email Address</th>
                <th className="px-4 py-2.5">Role</th>
                <th className="px-4 py-2.5">Status</th>
                <th className="px-4 py-2.5 text-right">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
              {filteredUsers.length === 0 ? (
                <tr>
                  <td colSpan={5} className="px-4 py-10 text-center text-slate-500 dark:text-slate-400">
                    No team members match "{searchTerm}".
                  </td>
                </tr>
              ) : (
                filteredUsers.map((user) => {
                  const isCurrentUser = user.id === currentUserId
                  const isSoleAdmin = user.role === 'administrator' && adminCount <= 1
                  return (
                    <tr
                      key={user.id}
                      className={
                        isCurrentUser
                          ? 'bg-amber-50/50 transition-colors dark:bg-amber-950/20'
                          : 'transition-colors hover:bg-slate-50/80 dark:hover:bg-slate-800/40'
                      }
                    >
                      <td className="px-4 py-2.5 font-semibold text-slate-900 dark:text-white">
                        <div className="flex items-center gap-2.5">
                          <div className="flex h-7 w-7 shrink-0 items-center justify-center rounded-full border border-slate-200/80 bg-slate-100 text-[11px] font-semibold text-slate-700 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-300">
                            {user.full_name.charAt(0).toUpperCase()}
                          </div>
                          <span>{user.full_name}</span>
                          {isCurrentUser && (
                            <span className="rounded-full bg-amber-100 px-2 py-0.5 text-[10px] font-semibold text-amber-900 dark:bg-amber-400/20 dark:text-amber-300">
                              You
                            </span>
                          )}
                        </div>
                      </td>
                      <td className="px-4 py-2.5 font-mono text-[11px] text-slate-600 dark:text-slate-300">
                        {user.email}
                      </td>
                      <td className="px-4 py-2.5">
                        <span
                          className={`inline-flex items-center gap-1 rounded-md border px-2 py-0.5 text-[11px] font-semibold ${ROLE_BADGE_MAP[user.role]}`}
                        >
                          <Shield className="h-3 w-3 shrink-0" />
                          {formatRoleLabel(user.role)}
                        </span>
                      </td>
                      <td className="px-4 py-2.5">
                        <span className="inline-flex items-center gap-1.5 rounded-full bg-emerald-50 px-2 py-0.5 text-[11px] font-medium text-emerald-700 dark:bg-emerald-950/50 dark:text-emerald-400">
                          <span className="h-1.5 w-1.5 rounded-full bg-emerald-500" />
                          Active
                        </span>
                      </td>
                      <td className="px-4 py-2.5 text-right">
                        <div className="flex items-center justify-end gap-2">
                          <select
                            aria-label={`Change role for ${user.full_name}`}
                            value={user.role}
                            onChange={(e) => handleRoleChange(user, e.target.value as UserRole)}
                            className="h-8 rounded-lg border border-slate-300 bg-white px-2 text-xs font-medium text-slate-700 focus:border-amber-500 focus:outline-none focus-visible:ring-2 focus-visible:ring-amber-400/70 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100"
                          >
                            <option value="marketing_intern">Marketing Intern</option>
                            <option value="marketing_lead">Marketing Lead</option>
                            <option value="administrator">Administrator</option>
                          </select>
                          <button
                            type="button"
                            onClick={() => {
                              if (!isApiMode) {
                                onToast?.('error', 'Password reset requires a connected API backend.')
                                return
                              }
                              setResetTarget(user)
                            }}
                            aria-label={`Reset password for ${user.full_name}`}
                            className="rounded-lg p-1.5 text-slate-400 transition hover:bg-amber-50 hover:text-amber-700 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-amber-400/70 dark:hover:bg-amber-950/50 dark:hover:text-amber-400"
                            title="Reset password (generates a one-time temporary password)"
                          >
                            <KeyRound className="h-4 w-4" />
                          </button>
                          <button
                            type="button"
                            onClick={() => handleRequestDeleteUser(user)}
                            disabled={isSoleAdmin}
                            aria-label={`Remove ${user.full_name}`}
                            className="rounded-lg p-1.5 text-slate-400 transition hover:bg-rose-50 hover:text-rose-600 disabled:cursor-not-allowed disabled:opacity-40 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-amber-400/70 dark:hover:bg-rose-950/50 dark:hover:text-rose-400"
                            title={
                              isSoleAdmin
                                ? 'Cannot remove the last administrator'
                                : 'Remove member'
                            }
                          >
                            <Trash2 className="h-4 w-4" />
                          </button>
                        </div>
                      </td>
                    </tr>
                  )
                })
              )}
            </tbody>
          </table>
        </div>
      </div>

      <ModalShell
        isOpen={isAddModalOpen}
        onClose={() => {
          setIsAddModalOpen(false)
          setAddError(null)
        }}
        title="Add Team Member"
        subtitle="Provision workspace access with an RBAC role."
        size="sm"
        footer={
          <>
            <button
              type="button"
              onClick={() => setIsAddModalOpen(false)}
              className="rounded-lg border border-slate-300 px-3.5 py-2 text-xs font-medium text-slate-700 transition hover:bg-slate-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-amber-400/70 dark:border-slate-700 dark:text-slate-200 dark:hover:bg-slate-800"
            >
              Cancel
            </button>
            <button
              type="submit"
              form="addUserForm"
              disabled={savingMember}
              className="rounded-lg bg-amber-400 px-4 py-2 text-xs font-bold text-slate-950 shadow-xs transition hover:bg-amber-300 disabled:opacity-60 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-amber-400/70"
            >
              {savingMember ? 'Saving...' : 'Save Member'}
            </button>
          </>
        }
      >
        <form id="addUserForm" onSubmit={handleAddSubmit} className="space-y-3.5">
          {addError && (
            <div
              role="alert"
              className="flex items-center gap-2 rounded-lg border border-rose-200 bg-rose-50 p-2.5 text-xs text-rose-700 dark:border-rose-900/60 dark:bg-rose-950/50 dark:text-rose-300"
            >
              <AlertCircle className="h-4 w-4 shrink-0" />
              <span>{addError}</span>
            </div>
          )}

          <div>
            <label
              htmlFor="new-member-email"
              className="mb-1 block text-xs font-medium text-slate-700 dark:text-slate-300"
            >
              Email Address <span className="text-rose-500">*</span>
            </label>
            <input
              id="new-member-email"
              type="email"
              required
              placeholder="name@school.edu"
              value={newEmail}
              onChange={(e) => setNewEmail(e.target.value)}
              className={inputClass}
            />
          </div>

          <div>
            <label
              htmlFor="new-member-name"
              className="mb-1 block text-xs font-medium text-slate-700 dark:text-slate-300"
            >
              Full Name
            </label>
            <input
              id="new-member-name"
              type="text"
              placeholder="First Last"
              value={newName}
              onChange={(e) => setNewName(e.target.value)}
              className={inputClass}
            />
          </div>

          <div>
            <label
              htmlFor="new-member-role"
              className="mb-1 block text-xs font-medium text-slate-700 dark:text-slate-300"
            >
              Role
            </label>
            <select
              id="new-member-role"
              value={newRole}
              onChange={(e) => setNewRole(e.target.value as UserRole)}
              className={inputClass}
            >
              <option value="marketing_intern">Marketing Intern (Drafts & submits)</option>
              <option value="marketing_lead">Marketing Lead (Approves & sends)</option>
              <option value="administrator">Administrator (Full control)</option>
            </select>
          </div>

          {isApiMode && (
            <div>
              <label
                htmlFor="new-member-password"
                className="mb-1 block text-xs font-medium text-slate-700 dark:text-slate-300"
              >
                Initial Password (optional)
              </label>
              <input
                id="new-member-password"
                type="password"
                placeholder="Leave blank to generate a one-time password"
                value={newPassword}
                onChange={(e) => setNewPassword(e.target.value)}
                className={inputClass}
              />
            </div>
          )}
        </form>
      </ModalShell>

      <ModalShell
        isOpen={isCsvModalOpen}
        onClose={() => setIsCsvModalOpen(false)}
        title="Import Team Roster from CSV"
        subtitle="Bulk add or update team members via CSV."
        size="lg"
        footer={
          <>
            <button
              type="button"
              onClick={() => setIsCsvModalOpen(false)}
              className="rounded-lg border border-slate-300 px-3.5 py-2 text-xs font-medium text-slate-700 transition hover:bg-slate-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-amber-400/70 dark:border-slate-700 dark:text-slate-200 dark:hover:bg-slate-800"
            >
              Close
            </button>
            <button
              type="button"
              disabled={!csvAnalysis || csvAnalysis.validRows.length === 0 || importingCsv}
              onClick={() => void handleExecuteCsvImport()}
              className="rounded-lg bg-amber-400 px-4 py-2 text-xs font-bold text-slate-950 shadow-xs transition hover:bg-amber-300 disabled:cursor-not-allowed disabled:opacity-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-amber-400/70"
            >
              {importingCsv
                ? 'Importing...'
                : `Import ${csvAnalysis?.validRows.length || 0} Members`}
            </button>
          </>
        }
      >
        <div className="space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-slate-200/80 bg-slate-50 px-3 py-2 text-xs text-slate-600 dark:border-slate-800 dark:bg-slate-800/50 dark:text-slate-400">
            <div>
              Columns:{' '}
              <code className="rounded border border-slate-200 bg-white px-1.5 py-0.5 font-mono text-[11px] text-slate-800 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200">
                email,name,role
              </code>
            </div>
            <span className="text-[11px] text-slate-500 dark:text-slate-400">
              Any valid email domain supported
            </span>
          </div>

          <div className="flex items-center gap-2">
            <input
              type="file"
              ref={fileInputRef}
              accept=".csv,text/csv"
              onChange={handleFileUpload}
              className="hidden"
            />
            <button
              type="button"
              onClick={() => fileInputRef.current?.click()}
              className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs font-medium text-slate-700 shadow-2xs transition hover:bg-slate-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-amber-400/70 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200 dark:hover:bg-slate-700"
            >
              <Upload className="h-3.5 w-3.5" />
              Select .csv File
            </button>
            <span className="text-xs text-slate-500 dark:text-slate-400">
              or paste rows below
            </span>
          </div>

          <textarea
            rows={4}
            value={csvRawText}
            onChange={(e) => handleCsvTextChange(e.target.value)}
            placeholder="email,name,role&#10;sarah.lead@gmail.com,Sarah Jenkins,marketing_lead&#10;alex@stanford.edu,Alex Rivera,marketing_intern"
            className={`${inputClass} font-mono`}
          />

          {csvAnalysis && (
            <div className="space-y-3">
              <div className="flex flex-wrap items-center gap-4 text-xs">
                <span className="inline-flex items-center gap-1 font-medium text-emerald-600 dark:text-emerald-400">
                  <CheckCircle2 className="h-3.5 w-3.5" />
                  {csvAnalysis.validRows.length} valid rows
                </span>
                {csvAnalysis.skippedDuplicates.length > 0 && (
                  <span className="text-slate-500">
                    {csvAnalysis.skippedDuplicates.length} duplicate emails skipped
                  </span>
                )}
                {csvAnalysis.invalidRows.length > 0 && (
                  <span className="inline-flex items-center gap-1 text-rose-600 dark:text-rose-400">
                    <AlertCircle className="h-3.5 w-3.5" />
                    {csvAnalysis.invalidRows.length} errors
                  </span>
                )}
              </div>

              {csvAnalysis.invalidRows.length > 0 && (
                <div className="max-h-28 space-y-1 overflow-y-auto rounded-lg bg-rose-50 p-2.5 text-xs text-rose-700 dark:bg-rose-950/40 dark:text-rose-300">
                  {csvAnalysis.invalidRows.map((err, idx) => (
                    <div key={idx}>
                      Row {err.rowNumber}: {err.reason}
                    </div>
                  ))}
                </div>
              )}

              {csvAnalysis.validRows.length > 0 && (
                <div className="max-h-48 overflow-auto rounded-lg border border-slate-200 dark:border-slate-800">
                  <table className="w-full text-left text-xs">
                    <thead className="border-b border-slate-200 bg-slate-50 font-semibold text-slate-600 dark:border-slate-800 dark:bg-slate-800/60 dark:text-slate-400">
                      <tr>
                        <th className="px-3 py-1.5">Email</th>
                        <th className="px-3 py-1.5">Name</th>
                        <th className="px-3 py-1.5">Role</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100 font-mono text-[11px] dark:divide-slate-800">
                      {csvAnalysis.validRows.map((r, i) => (
                        <tr key={i}>
                          <td className="px-3 py-1.5 text-slate-900 dark:text-white">{r.email}</td>
                          <td className="px-3 py-1.5 font-sans">{r.full_name}</td>
                          <td className="px-3 py-1.5 text-amber-700 dark:text-amber-400">
                            {formatRoleLabel(r.role)}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </div>
          )}
        </div>
      </ModalShell>

      <ConfirmDialog
        isOpen={Boolean(resetTarget)}
        title="Reset password?"
        message={`Reset the password for ${resetTarget?.full_name || ''} (${resetTarget?.email || ''})? A new one-time temporary password will be generated and their current password will stop working.`}
        confirmLabel={resettingPassword ? 'Resetting...' : 'Reset password'}
        tone="warning"
        onConfirm={() => void handleConfirmResetPassword()}
        onCancel={() => setResetTarget(null)}
      />

      <ConfirmDialog
        isOpen={Boolean(deleteTarget)}
        title="Remove team member?"
        message={`Remove ${deleteTarget?.full_name || ''} (${deleteTarget?.email || ''}) from the workspace?`}
        confirmLabel="Remove member"
        tone="danger"
        onConfirm={handleConfirmDeleteUser}
        onCancel={() => setDeleteTarget(null)}
      />
    </div>
  )
}
