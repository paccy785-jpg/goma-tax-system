import React, { useEffect, useMemo, useState } from 'react';
import {
  UsersRound,
  Plus,
  Search,
  X,
  MapPin,
  Phone,
  Mail,
  Pencil,
  Trash2,
  UserCheck,
  CalendarDays,
  AlertTriangle,
  ClipboardList,
} from 'lucide-react';
import {
  FieldAgent,
  FIELD_AGENT_STATUSES,
  FieldAgentStatus,
  UserRole,
  normalizeFieldAgentStatus,
} from '../types';
import { useToast } from '../contexts/ToastContext';
import { useAuth } from '../contexts/AuthContext';
import { todayDateString } from '../utils/date';
import {
  createFieldAgent,
  deleteFieldAgent,
  setFieldAgentStatus,
  subscribeToFieldAgents,
  updateFieldAgent,
} from '../services/fieldAgentService';
import { PageHeader, Button, Badge, Panel, MetricStrip, EmptyState } from './ui';
import { FieldTaxpayerLookup } from './fieldAgents/FieldTaxpayerLookup';

interface FieldAgentsViewProps {
  userRole: UserRole;
  /**
   * The Taxpayer lookup subtab's screen. Left out on DPRNK (its own lookup:
   * property and rental taxes); the DGI portal passes its own, read from the
   * DGI declarations and payments — so neither portal shows the other's figures.
   */
  lookup?: React.ReactNode;
}

type StatusFilter = 'all' | FieldAgentStatus;

/** Field Agents subtabs: the agent roster, and the taxpayer lookup agents use in the field. */
type FieldAgentsSubTab = 'register' | 'lookup';
const FIELD_AGENTS_SUBTABS: { id: FieldAgentsSubTab; label: string; hint: string }[] = [
  { id: 'register', label: 'Agent register', hint: 'The field agents on the roster' },
  { id: 'lookup', label: 'Taxpayer lookup', hint: 'A taxpayer’s declaration documents and payment history' },
];

/** Segmented subtab control — the same look as the Registration subtabs. */
const FieldAgentsSubTabBar: React.FC<{
  active: FieldAgentsSubTab;
  onChange: (id: FieldAgentsSubTab) => void;
}> = ({ active, onChange }) => (
  <div
    role="tablist"
    aria-label="Field Agents sections"
    className="inline-flex items-center gap-1 p-1 rounded-[12px] bg-surface2 border border-line"
  >
    {FIELD_AGENTS_SUBTABS.map((tab) => {
      const isActive = tab.id === active;
      return (
        <button
          key={tab.id}
          type="button"
          role="tab"
          aria-selected={isActive}
          title={tab.hint}
          onClick={() => onChange(tab.id)}
          className={`px-4 py-2 rounded-[9px] text-xs font-semibold transition-premium cursor-pointer whitespace-nowrap ${
            isActive
              ? 'bg-surface text-accent shadow-[0_2px_8px_oklch(20%_0.03_260/0.08)] border border-accent/20'
              : 'text-muted hover:text-ink border border-transparent'
          }`}
        >
          {tab.label}
        </button>
      );
    })}
  </div>
);

const STATUS_BADGE: Record<FieldAgentStatus, { variant: 'sage' | 'warn' | 'danger'; label: string }> = {
  Active: { variant: 'sage', label: 'Active' },
  'On Leave': { variant: 'warn', label: 'On leave' },
  Inactive: { variant: 'danger', label: 'Inactive' },
};

const initialsOf = (name: string) =>
  name
    .split(/\s+/)
    .map((p) => p[0])
    .filter(Boolean)
    .slice(0, 2)
    .join('')
    .toUpperCase() || 'FA';

const formatDate = (iso: string) => {
  if (!iso) return '—';
  const day = /^\d{4}-\d{2}-\d{2}/.test(iso) ? iso.slice(0, 10) : iso;
  const parsed = new Date(day);
  return isNaN(parsed.getTime()) ? day : parsed.toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' });
};

const inputClass =
  'w-full px-3.5 py-2 bg-surface2 border border-line rounded-[10px] text-xs text-ink placeholder:text-faint focus:border-accent focus:outline-none transition-premium font-sans';

export const FieldAgentsView: React.FC<FieldAgentsViewProps> = ({ userRole, lookup }) => {
  const { showToast } = useToast();
  const { userProfile } = useAuth();
  const canModify = userRole === 'Admin' || userRole === 'Supervisor';
  const actor = {
    uid: userProfile?.uid || 'local_session',
    displayName: userProfile?.displayName || 'Tax Officer',
    role: userRole,
  };

  const [subTab, setSubTab] = useState<FieldAgentsSubTab>('register');
  const [agents, setAgents] = useState<FieldAgent[]>([]);
  const [loading, setLoading] = useState(true);
  const [query, setQuery] = useState('');
  const [statusFilter, setStatusFilter] = useState<StatusFilter>('all');
  const [formOpen, setFormOpen] = useState(false);
  const [editing, setEditing] = useState<FieldAgent | null>(null);
  const [saving, setSaving] = useState(false);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [confirmDelete, setConfirmDelete] = useState<FieldAgent | null>(null);

  useEffect(() => {
    let mounted = true;
    const unsub = subscribeToFieldAgents((list) => {
      if (!mounted) return;
      setAgents(list);
      setLoading(false);
    });
    return () => {
      mounted = false;
      unsub();
    };
  }, []);

  const metrics = useMemo(() => {
    const active = agents.filter((a) => a.status === 'Active').length;
    const onLeave = agents.filter((a) => a.status === 'On Leave').length;
    const inactive = agents.filter((a) => a.status === 'Inactive').length;
    const zones = new Set(agents.map((a) => a.assignedZone.trim().toLowerCase()).filter(Boolean)).size;
    return { active, onLeave, inactive, zones };
  }, [agents]);

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    return agents
      .filter((a) => statusFilter === 'all' || a.status === statusFilter)
      .filter((a) => {
        if (!q) return true;
        return [a.fullName, a.matricule, a.phone, a.email || '', a.assignedZone, a.specialty]
          .join(' ')
          .toLowerCase()
          .includes(q);
      })
      .sort((a, b) => a.fullName.localeCompare(b.fullName));
  }, [agents, query, statusFilter]);

  const openNew = () => {
    setEditing(null);
    setFormOpen(true);
  };

  const openEdit = (agent: FieldAgent) => {
    setEditing(agent);
    setFormOpen(true);
  };

  const handleStatus = async (agent: FieldAgent) => {
    const next: FieldAgentStatus = agent.status === 'Active' ? 'Inactive' : 'Active';
    setBusyId(agent.id);
    try {
      await setFieldAgentStatus(agent, next, actor);
      showToast(`${agent.fullName} marked ${next.toLowerCase()}.`, 'success');
    } catch (err: any) {
      showToast(err?.message || 'Could not update the agent status.', 'error');
    } finally {
      setBusyId(null);
    }
  };

  const handleDelete = async () => {
    if (!confirmDelete) return;
    setBusyId(confirmDelete.id);
    try {
      await deleteFieldAgent(confirmDelete, actor);
      showToast(`${confirmDelete.fullName} removed from the field register.`, 'success');
      setConfirmDelete(null);
    } catch (err: any) {
      showToast(err?.message || 'Could not remove the agent.', 'error');
    } finally {
      setBusyId(null);
    }
  };

  return (
    <div className="space-y-8 font-sans">
      <PageHeader
        eyebrow="Field operations"
        title="Field Agents"
        description="Officers deployed to taxpayer visits, notices and field control."
        actions={
          canModify && subTab === 'register' ? (
            <Button variant="primary" size="md" icon={<Plus className="w-4 h-4" />} onClick={openNew}>
              Add field agent
            </Button>
          ) : undefined
        }
      />

      <FieldAgentsSubTabBar active={subTab} onChange={setSubTab} />

      {subTab === 'lookup' ? (
        lookup ?? <FieldTaxpayerLookup />
      ) : (
      <>
      <MetricStrip
        columns={4}
        items={[
          {
            label: 'Total agents',
            value: agents.length,
            subline: 'Registered in the field roster',
            icon: <UsersRound className="w-4 h-4 text-accent" />,
          },
          {
            label: 'Active',
            value: metrics.active,
            trend: `${metrics.onLeave} on leave`,
            trendType: 'sage',
            subline: 'Currently on duty',
            icon: <UserCheck className="w-4 h-4 text-sage" />,
          },
          {
            label: 'Inactive',
            value: metrics.inactive,
            trendType: metrics.inactive > 0 ? 'warn' : 'muted',
            subline: 'Not currently deployed',
            icon: <ClipboardList className="w-4 h-4 text-muted" />,
          },
          {
            label: 'Zones covered',
            value: metrics.zones,
            subline: 'Distinct assigned zones',
            icon: <MapPin className="w-4 h-4 text-accent" />,
          },
        ]}
      />

      <Panel
        title="Field agent register"
        subtitle={`Displaying ${filtered.length} of ${agents.length} agents`}
        padding="none"
      >
        <div className="p-4 sm:p-5 border-b border-line bg-surface2/30 flex flex-col sm:flex-row gap-3">
          <div className="relative w-full sm:w-72">
            <Search className="w-4 h-4 text-muted absolute left-3 top-1/2 -translate-y-1/2" />
            <input
              type="search"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="Search name, matricule, zone…"
              aria-label="Search field agents"
              className="w-full pl-9 pr-3 py-2 bg-surface border border-line rounded-[10px] text-xs text-ink placeholder:text-muted focus:border-accent focus:outline-none transition-premium font-sans"
            />
          </div>
          <div className="flex items-center gap-1.5 flex-wrap">
            {(['all', ...FIELD_AGENT_STATUSES] as StatusFilter[]).map((s) => (
              <button
                key={s}
                type="button"
                onClick={() => setStatusFilter(s)}
                className={`px-2.5 py-1.5 rounded-[8px] text-[12px] font-medium transition-premium cursor-pointer ${
                  statusFilter === s
                    ? 'bg-accent text-white font-semibold'
                    : 'bg-surface text-muted hover:bg-line hover:text-ink border border-line'
                }`}
              >
                {s === 'all' ? 'All' : s}
              </button>
            ))}
          </div>
        </div>

        {loading ? (
          <div className="px-6 py-10 text-center text-xs text-muted">Loading field agents…</div>
        ) : filtered.length === 0 ? (
          <div className="p-6">
            <EmptyState
              icon={<UsersRound className="w-5 h-5" />}
              title={query || statusFilter !== 'all' ? 'No matching agents' : 'No field agents yet'}
              description={
                query || statusFilter !== 'all'
                  ? 'No agent matches the current search and filter.'
                  : 'Add an officer to start the field roster.'
              }
              actionLabel={canModify && !query && statusFilter === 'all' ? 'Add field agent' : undefined}
              onAction={canModify && !query && statusFilter === 'all' ? openNew : undefined}
            />
          </div>
        ) : (
          <div className="overflow-x-auto scrollbar-thin">
            <table className="premium-table w-full min-w-[880px] text-left border-collapse font-sans">
              <thead>
                <tr className="border-b border-line bg-surface2/50">
                  {['Agent', 'Contact', 'Assigned zone', 'Specialty', 'Status', 'Joined', 'Actions'].map((h) => (
                    <th
                      key={h}
                      scope="col"
                      className="px-4 py-3.5 text-[11px] font-bold uppercase tracking-[0.06em] text-faint whitespace-nowrap"
                    >
                      {h}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody className="divide-y divide-line">
                {filtered.map((a) => {
                  const badge = STATUS_BADGE[a.status];
                  return (
                    <tr key={a.id} className="hover:bg-surface2/30 transition-premium">
                      <td className="px-4 py-3.5">
                        <div className="flex items-center gap-2.5 min-w-0">
                          <span className="w-8 h-8 rounded-[9px] bg-accent/10 text-accent font-bold text-[11px] flex items-center justify-center shrink-0">
                            {initialsOf(a.fullName)}
                          </span>
                          <div className="min-w-0">
                            <div className="text-xs font-bold text-ink truncate">{a.fullName}</div>
                            <div className="text-[11px] text-muted font-mono truncate">{a.matricule || '—'}</div>
                          </div>
                        </div>
                      </td>
                      <td className="px-4 py-3.5">
                        <div className="text-xs text-ink flex items-center gap-1.5">
                          <Phone className="w-3 h-3 text-faint" />
                          {a.phone || '—'}
                        </div>
                        {a.email && (
                          <div className="text-[11px] text-muted flex items-center gap-1.5 mt-1 truncate max-w-[190px]">
                            <Mail className="w-3 h-3 text-faint shrink-0" />
                            <span className="truncate">{a.email}</span>
                          </div>
                        )}
                      </td>
                      <td className="px-4 py-3.5">
                        <span className="text-xs text-ink flex items-center gap-1.5">
                          <MapPin className="w-3 h-3 text-faint" />
                          {a.assignedZone || '—'}
                        </span>
                      </td>
                      <td className="px-4 py-3.5 text-xs text-ink">{a.specialty || '—'}</td>
                      <td className="px-4 py-3.5">
                        <Badge variant={badge.variant} dot size="sm">{badge.label}</Badge>
                      </td>
                      <td className="px-4 py-3.5">
                        <span className="text-xs text-ink font-mono tabular-nums whitespace-nowrap flex items-center gap-1.5">
                          <CalendarDays className="w-3 h-3 text-faint" />
                          {formatDate(a.joinedAt)}
                        </span>
                      </td>
                      <td className="px-4 py-3.5 text-right">
                        {canModify ? (
                          <div className="flex items-center justify-end gap-1.5">
                            <button
                              type="button"
                              onClick={() => openEdit(a)}
                              title="Edit agent"
                              className="p-1.5 rounded-[8px] border border-line bg-surface text-accent hover:bg-surface2 transition-premium cursor-pointer"
                            >
                              <Pencil className="w-3.5 h-3.5" />
                            </button>
                            <button
                              type="button"
                              onClick={() => void handleStatus(a)}
                              disabled={busyId === a.id}
                              title={a.status === 'Active' ? 'Mark inactive' : 'Mark active'}
                              className="p-1.5 rounded-[8px] border border-line bg-surface text-sage hover:bg-surface2 transition-premium cursor-pointer disabled:opacity-50"
                            >
                              <UserCheck className="w-3.5 h-3.5" />
                            </button>
                            <button
                              type="button"
                              onClick={() => setConfirmDelete(a)}
                              title="Remove agent"
                              className="p-1.5 rounded-[8px] border border-danger/30 bg-danger/10 text-danger hover:bg-danger/20 transition-premium cursor-pointer"
                            >
                              <Trash2 className="w-3.5 h-3.5" />
                            </button>
                          </div>
                        ) : (
                          <span className="text-[11px] text-faint">Read only</span>
                        )}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </Panel>
      </>
      )}

      {formOpen && (
        <FieldAgentFormModal
          agent={editing}
          saving={saving}
          onClose={() => setFormOpen(false)}
          onSave={async (values) => {
            setSaving(true);
            try {
              if (editing) await updateFieldAgent(editing, { ...values, actor });
              else await createFieldAgent({ ...values, actor });
              showToast(editing ? 'Field agent updated.' : 'Field agent added.', 'success');
              setFormOpen(false);
            } catch (err: any) {
              showToast(err?.message || 'Could not save the field agent.', 'error');
            } finally {
              setSaving(false);
            }
          }}
        />
      )}

      {confirmDelete && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-navy/60 backdrop-blur-xs"
          onMouseDown={(e) => e.target === e.currentTarget && setConfirmDelete(null)}
        >
          <div className="bg-surface rounded-[18px] border border-line shadow-2xl w-full max-w-md p-6">
            <div className="flex items-start gap-3">
              <span className="w-9 h-9 rounded-[10px] bg-danger/10 text-danger flex items-center justify-center shrink-0">
                <AlertTriangle className="w-4 h-4" />
              </span>
              <div className="min-w-0">
                <h2 className="font-display text-base font-bold text-ink">Remove field agent?</h2>
                <p className="text-xs text-muted mt-1">
                  {confirmDelete.fullName} will be removed from the field register. This action is recorded in the audit log.
                </p>
              </div>
            </div>
            <div className="mt-6 flex items-center justify-end gap-2">
              <Button variant="ghost" size="md" onClick={() => setConfirmDelete(null)}>Cancel</Button>
              <Button
                variant="danger"
                size="md"
                disabled={busyId === confirmDelete.id}
                onClick={() => void handleDelete()}
              >
                {busyId === confirmDelete.id ? 'Removing…' : 'Remove agent'}
              </Button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};

interface FieldAgentFormValues {
  fullName: string;
  matricule: string;
  phone: string;
  email: string;
  assignedZone: string;
  specialty: string;
  status: FieldAgentStatus;
  joinedAt: string;
}

const FieldAgentFormModal: React.FC<{
  agent: FieldAgent | null;
  saving: boolean;
  onClose: () => void;
  onSave: (values: FieldAgentFormValues) => void;
}> = ({ agent, saving, onClose, onSave }) => {
  const [values, setValues] = useState<FieldAgentFormValues>({
    fullName: agent?.fullName || '',
    matricule: agent?.matricule || '',
    phone: agent?.phone || '',
    email: agent?.email || '',
    assignedZone: agent?.assignedZone || '',
    specialty: agent?.specialty || '',
    status: agent?.status || 'Active',
    joinedAt: agent?.joinedAt?.slice(0, 10) || todayDateString(),
  });
  const [touched, setTouched] = useState(false);
  const invalid = values.fullName.trim() === '' || values.phone.trim() === '' || values.assignedZone.trim() === '';

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && onClose();
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose]);

  const set = (k: keyof FieldAgentFormValues, v: string) =>
    setValues((prev) => ({ ...prev, [k]: k === 'status' ? normalizeFieldAgentStatus(v) : v }));

  const submit = (e: React.FormEvent) => {
    e.preventDefault();
    setTouched(true);
    if (invalid || saving) return;
    onSave(values);
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-navy/60 backdrop-blur-xs"
      onMouseDown={(e) => e.target === e.currentTarget && onClose()}
    >
      <form
        onSubmit={submit}
        className="bg-surface rounded-[18px] border border-line shadow-2xl w-full max-w-lg max-h-[92vh] flex flex-col overflow-hidden"
      >
        <div className="shrink-0 px-6 py-4.5 border-b border-line flex items-center justify-between gap-3">
          <div>
            <span className="text-[11px] font-bold uppercase tracking-[0.14em] text-accent">Field operations</span>
            <h2 className="font-display text-lg font-bold text-ink tracking-tight">
              {agent ? 'Edit field agent' : 'Add field agent'}
            </h2>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close"
            className="p-1.5 rounded-[8px] text-muted hover:text-ink hover:bg-surface2 transition-premium cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="flex-1 min-h-0 overflow-y-auto p-6 grid grid-cols-1 sm:grid-cols-2 gap-4">
          <div className="sm:col-span-2">
            <label className="block text-xs font-semibold text-ink mb-1">Full name *</label>
            <input
              className={inputClass}
              value={values.fullName}
              onChange={(e) => set('fullName', e.target.value)}
              placeholder="e.g. Jean Kabila"
              aria-invalid={touched && values.fullName.trim() === ''}
            />
          </div>
          <div>
            <label className="block text-xs font-semibold text-ink mb-1">Staff ID</label>
            <input
              className={inputClass}
              value={values.matricule}
              onChange={(e) => set('matricule', e.target.value)}
              placeholder="e.g. FA-0241"
            />
          </div>
          <div>
            <label className="block text-xs font-semibold text-ink mb-1">Phone *</label>
            <input
              className={inputClass}
              value={values.phone}
              onChange={(e) => set('phone', e.target.value)}
              placeholder="e.g. +243 97 000 0000"
              aria-invalid={touched && values.phone.trim() === ''}
            />
          </div>
          <div className="sm:col-span-2">
            <label className="block text-xs font-semibold text-ink mb-1">Email</label>
            <input
              type="email"
              className={inputClass}
              value={values.email}
              onChange={(e) => set('email', e.target.value)}
              placeholder="optional"
            />
          </div>
          <div>
            <label className="block text-xs font-semibold text-ink mb-1">Assigned zone *</label>
            <input
              className={inputClass}
              value={values.assignedZone}
              onChange={(e) => set('assignedZone', e.target.value)}
              placeholder="e.g. Goma commune"
              aria-invalid={touched && values.assignedZone.trim() === ''}
            />
          </div>
          <div>
            <label className="block text-xs font-semibold text-ink mb-1">Specialty</label>
            <input
              className={inputClass}
              value={values.specialty}
              onChange={(e) => set('specialty', e.target.value)}
              placeholder="e.g. Tax audit"
            />
          </div>
          <div>
            <label className="block text-xs font-semibold text-ink mb-1">Status</label>
            <select
              className={`${inputClass} cursor-pointer`}
              value={values.status}
              onChange={(e) => set('status', e.target.value)}
            >
              {FIELD_AGENT_STATUSES.map((s) => (
                <option key={s} value={s}>{s}</option>
              ))}
            </select>
          </div>
          <div>
            <label className="block text-xs font-semibold text-ink mb-1">Joined date</label>
            <input
              type="date"
              className={`${inputClass} tabular-nums`}
              value={values.joinedAt}
              onChange={(e) => set('joinedAt', e.target.value)}
            />
          </div>
          {touched && invalid && (
            <p className="sm:col-span-2 text-[11px] text-danger">Fill in name, phone and assigned zone.</p>
          )}
        </div>

        <div className="shrink-0 px-6 py-3.5 border-t border-line bg-surface2/40 flex items-center justify-end gap-2">
          <Button variant="ghost" size="md" onClick={onClose}>Cancel</Button>
          <Button type="submit" variant="primary" size="md" disabled={saving || invalid}>
            {saving ? 'Saving…' : agent ? 'Save changes' : 'Add agent'}
          </Button>
        </div>
      </form>
    </div>
  );
};
