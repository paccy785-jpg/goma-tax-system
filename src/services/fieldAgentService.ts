import {
  collection,
  doc,
  getDocs,
  setDoc,
  updateDoc,
  deleteDoc,
  limit,
  query,
  onSnapshot,
  type Unsubscribe,
} from 'firebase/firestore';
import { db, handleFirestoreError, OperationType } from '../firebase/config';
import { emitGlobalToast } from '../contexts/ToastContext';
import { logAuditEvent } from './dbService';
import { intentId } from './idempotency';
import {
  FieldAgent,
  FieldAgentStatus,
  UserRole,
  normalizeFieldAgentStatus,
} from '../types';

const COLLECTION = 'fieldAgents';

export interface FieldAgentActor {
  uid: string;
  displayName: string;
  role: UserRole;
}

function normalizeFieldAgent(raw: any): FieldAgent {
  return {
    id: String(raw?.id || `agent_${Date.now().toString(36)}`),
    fullName: String(raw?.fullName || 'Unnamed agent').trim() || 'Unnamed agent',
    matricule: String(raw?.matricule || '').trim(),
    phone: String(raw?.phone || '').trim(),
    email: raw?.email ? String(raw.email).trim() : undefined,
    assignedZone: String(raw?.assignedZone || '').trim(),
    specialty: String(raw?.specialty || '').trim(),
    status: normalizeFieldAgentStatus(raw?.status),
    joinedAt: String(raw?.joinedAt || raw?.createdAt || new Date().toISOString()),
    createdAt: String(raw?.createdAt || new Date().toISOString()),
    updatedAt: raw?.updatedAt ? String(raw.updatedAt) : undefined,
    createdBy: String(raw?.createdBy || ''),
    createdByName: String(raw?.createdByName || 'Officer'),
  };
}

// ---------------------------------------------------------------------------
// Reads
// ---------------------------------------------------------------------------

export async function getFieldAgents(): Promise<FieldAgent[]> {
  try {
    const snapshot = await getDocs(collection(db, COLLECTION));
    return snapshot.docs.map((d) => normalizeFieldAgent({ id: d.id, ...d.data() }));
  } catch (err) {
    handleFirestoreError(err, OperationType.LIST, COLLECTION);
    return [];
  }
}

export function subscribeToFieldAgents(
  onData: (agents: FieldAgent[]) => void,
  onError?: (err: any) => void,
  limitCount = 300
): Unsubscribe {
  const q = query(collection(db, COLLECTION), limit(limitCount));
  const unsubscribe = onSnapshot(
    q,
    (snapshot) => {
      onData(snapshot.docs.map((d) => normalizeFieldAgent({ id: d.id, ...d.data() })));
    },
    (err) => {
      console.error('[Firestore Listener] Error on fieldAgents:', err);
      emitGlobalToast(
        `Error syncing field agents: ${err?.message || 'Permission or network issue'}`,
        'error',
        'Sync Error'
      );
      if (onError) onError(err);
      onData([]);
    }
  );
  return () => unsubscribe();
}

// ---------------------------------------------------------------------------
// Writes
// ---------------------------------------------------------------------------

export interface CreateFieldAgentInput {
  fullName: string;
  matricule: string;
  phone: string;
  email?: string;
  assignedZone: string;
  specialty: string;
  status: FieldAgentStatus;
  joinedAt: string;
  actor: FieldAgentActor;
}

export async function createFieldAgent(input: CreateFieldAgentInput): Promise<FieldAgent> {
  const now = new Date().toISOString();
  const id = intentId('fa', 'fieldAgent.create', [
    input.fullName,
    input.matricule,
    input.phone,
    input.actor.uid,
  ]);
  const agent: FieldAgent = {
    id,
    fullName: input.fullName.trim(),
    matricule: input.matricule.trim(),
    phone: input.phone.trim(),
    email: input.email?.trim() || undefined,
    assignedZone: input.assignedZone.trim(),
    specialty: input.specialty.trim(),
    status: input.status,
    joinedAt: input.joinedAt || now,
    createdAt: now,
    createdBy: input.actor.uid,
    createdByName: input.actor.displayName,
  };
  try {
    await setDoc(doc(db, COLLECTION, id), agent);
  } catch (err) {
    handleFirestoreError(err, OperationType.WRITE, `${COLLECTION}/${id}`);
  }
  await logAuditEvent(
    input.actor.uid,
    input.actor.displayName,
    input.actor.role,
    'FIELD_AGENT_CREATED',
    'FieldAgent',
    id,
    `Field agent "${agent.fullName}" (${agent.matricule || 'no matricule'}) registered for ${agent.assignedZone || 'unassigned zone'}.`
  );
  return agent;
}

export interface UpdateFieldAgentInput extends Omit<CreateFieldAgentInput, 'actor'> {
  actor: FieldAgentActor;
}

export async function updateFieldAgent(
  agent: FieldAgent,
  input: UpdateFieldAgentInput
): Promise<FieldAgent> {
  const now = new Date().toISOString();
  const updated: FieldAgent = {
    ...agent,
    fullName: input.fullName.trim(),
    matricule: input.matricule.trim(),
    phone: input.phone.trim(),
    email: input.email?.trim() || undefined,
    assignedZone: input.assignedZone.trim(),
    specialty: input.specialty.trim(),
    status: input.status,
    joinedAt: input.joinedAt || agent.joinedAt,
    updatedAt: now,
  };
  try {
    await updateDoc(doc(db, COLLECTION, agent.id), {
      fullName: updated.fullName,
      matricule: updated.matricule,
      phone: updated.phone,
      email: updated.email || null,
      assignedZone: updated.assignedZone,
      specialty: updated.specialty,
      status: updated.status,
      joinedAt: updated.joinedAt,
      updatedAt: now,
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, `${COLLECTION}/${agent.id}`);
  }
  await logAuditEvent(
    input.actor.uid,
    input.actor.displayName,
    input.actor.role,
    'FIELD_AGENT_UPDATED',
    'FieldAgent',
    agent.id,
    `Field agent "${updated.fullName}" (${updated.matricule || 'no matricule'}) record updated.`
  );
  return updated;
}

export async function setFieldAgentStatus(
  agent: FieldAgent,
  status: FieldAgentStatus,
  actor: FieldAgentActor
): Promise<void> {
  try {
    await updateDoc(doc(db, COLLECTION, agent.id), {
      status,
      updatedAt: new Date().toISOString(),
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, `${COLLECTION}/${agent.id}`);
  }
  await logAuditEvent(
    actor.uid,
    actor.displayName,
    actor.role,
    'FIELD_AGENT_STATUS_CHANGED',
    'FieldAgent',
    agent.id,
    `Field agent "${agent.fullName}" status changed from ${agent.status} to ${status} by ${actor.displayName}.`
  );
}

export async function deleteFieldAgent(agent: FieldAgent, actor: FieldAgentActor): Promise<void> {
  try {
    await deleteDoc(doc(db, COLLECTION, agent.id));
  } catch (err) {
    handleFirestoreError(err, OperationType.DELETE, `${COLLECTION}/${agent.id}`);
  }
  await logAuditEvent(
    actor.uid,
    actor.displayName,
    actor.role,
    'FIELD_AGENT_DELETED',
    'FieldAgent',
    agent.id,
    `Field agent "${agent.fullName}" (${agent.matricule || 'no matricule'}) removed from the field register by ${actor.displayName}.`
  );
}
