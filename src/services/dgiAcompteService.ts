import { collection, query, Unsubscribe } from 'firebase/firestore';
import { db } from '../firebase/config';
import { docsByFieldDesc, listenCollection } from './liveQuery';

/**
 * Bordereaux de versement d’acompte provisionnel, DGI portal. Only counted
 * for now (the ACOMPTE subtab's "Déclarations enregistrées" card); nothing
 * files them yet, and the Firestore rules allow read only.
 */
export const DGI_ACOMPTE_DECLARATIONS_COLLECTION = 'dgiAcompteDeclarations';

export interface DgiAcompteDeclaration {
  id: string;
  contribuableName?: string;
  createdAt?: string;
}

/** Live list of saved bordereaux, newest first. */
export function subscribeToDgiAcompteDeclarations(
  onData: (rows: DgiAcompteDeclaration[]) => void,
  onError?: (err: unknown) => void
): Unsubscribe {
  return listenCollection(
    {
      key: DGI_ACOMPTE_DECLARATIONS_COLLECTION,
      shared: true,
      sharedQuery: () => collection(db, DGI_ACOMPTE_DECLARATIONS_COLLECTION),
      directQuery: () => query(collection(db, DGI_ACOMPTE_DECLARATIONS_COLLECTION)),
      order: (s) => docsByFieldDesc(s, 'createdAt'),
    },
    (snap) => onData(snap.docs.map((d) => ({ ...(d.data() as DgiAcompteDeclaration), id: d.id }))),
    (err) => {
      console.warn('[DgiAcompte] Listener error:', err);
      if (onError) onError(err);
      onData([]);
    }
  );
}
