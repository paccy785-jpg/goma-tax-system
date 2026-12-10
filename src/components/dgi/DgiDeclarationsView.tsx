import React, { useEffect, useState } from 'react';
import { PageHeader } from '../ui';
import { subscribeToBusinesses } from '../../services/dbService';
import { DgiCalculImpotView } from './DgiCalculImpotView';
import { DgiTvaView } from './DgiTvaView';
import { DgiIbpView } from './DgiIbpView';
import { DgiIbpPetitesView } from './DgiIbpPetitesView';
import { DgiAcompteView } from './DgiAcompteView';
import { DgiSoldeIbpPetitesView } from './DgiSoldeIbpPetitesView';
import { DgiIbpMicroView } from './DgiIbpMicroView';
import { DgiTaxSubTabs, type DgiTaxSubTab } from './DgiTaxSubTabs';
import type { Business, UserRole } from '../../types';

type Actor = { uid: string; displayName: string; role: UserRole };

/** The subtabs of the Declarations tab. */
type DeclarationsSubTab = 'calcul' | 'tva' | 'ibp' | 'ibpPetites' | 'acompte' | 'soldeIbpPetites' | 'ibpMicro';
// The official titles, kept in French in both languages.
const SUBTABS: DgiTaxSubTab<DeclarationsSubTab>[] = [
  { id: 'calcul', code: 'IPR', label: 'IMPÔTS PROFESSIONNEL ET EXCEPTIONNEL SUR LES RÉMUNÉRATIONS', hint: 'IMPÔTS PROFESSIONNEL ET EXCEPTIONNEL SUR LES RÉMUNÉRATIONS' },
  { id: 'tva', code: 'TVA', label: 'TAXE SUR LA VALEUR AJOUTEE', hint: 'TAXE SUR LA VALEUR AJOUTEE' },
  { id: 'ibp', code: 'IBP', label: 'IMPÔT SUR LES BENEFICES ET PROFITS A CHARGE DES GRANDES ET MOYENNES ENTREPRISES', hint: 'IMPÔT SUR LES BENEFICES ET PROFITS A CHARGE DES GRANDES ET MOYENNES ENTREPRISES' },
  { id: 'ibpPetites', code: 'IBP-PE', label: 'DECLARATION DE IBP A CHARGE DES PETITES ENTREPRISES', hint: 'DECLARATION DE IBP A CHARGE DES PETITES ENTREPRISES' },
  { id: 'acompte', code: 'ACOMPTE', label: 'BORDEREAU DE VERSEMENT D’ACOMPTE PROVISIONNEL', hint: 'BORDEREAU DE VERSEMENT D’ACOMPTE PROVISIONNEL' },
  // The full title is too long for a tile: the tile shows SOLDE IBP-PE, the full
  // title is its tooltip and the heading of its panel.
  { id: 'soldeIbpPetites', code: 'SOLDE IBP-PE', label: 'BORDEREAU DE VERSEMENT DU SOLDE DE IBP A CHARGE DES PETITES ENTREPRISES', hint: 'BORDEREAU DE VERSEMENT DU SOLDE DE IBP A CHARGE DES PETITES ENTREPRISES' },
  // Too long for a tile as well: the tile shows IBP-MICRO, the full title is its
  // tooltip and the heading of its panel.
  { id: 'ibpMicro', code: 'IBP-MICRO', label: 'DECLARATION DE L’IMPOT FORFAITAIRE A CHARGE DES MICRO ESES EN MATIERE D’IBP', hint: 'DECLARATION DE L’IMPOT FORFAITAIRE A CHARGE DES MICRO ESES EN MATIERE D’IBP' },
];

/**
 * The Declarations tab of the DGI portal: its subtab bar — Calcul d'impôt,
 * moved here from Registration — and the active subtab.
 */
export const DgiDeclarationsView: React.FC<{ userRole: UserRole; actor: Actor }> = ({ userRole, actor }) => {
  const [subTab, setSubTab] = useState<DeclarationsSubTab>('calcul');
  const [taxpayers, setTaxpayers] = useState<Business[]>([]);

  // The registered taxpayers, live, for the Nouveau calcul card's search field.
  useEffect(() => subscribeToBusinesses((b) => setTaxpayers(b || [])), []);

  // Same rule as on Registration: Admin and Cashier may record a calcul.
  const canModify = userRole === 'Admin' || userRole === 'Cashier';

  return (
    <div className="space-y-8 font-sans">
      <PageHeader title="Declarations" titleSizeClassName="text-xl sm:text-[26px]" />

      {/* One tile per tax: its short code, then its full official title. */}
      <DgiTaxSubTabs<DeclarationsSubTab> tabs={SUBTABS} active={subTab} onChange={setSubTab} ariaLabel="Declarations sections" codeOnly />

      {subTab === 'calcul' && <DgiCalculImpotView canModify={canModify} taxpayers={taxpayers} actor={actor} />}

      {/* Taxe sur la valeur ajoutée — its table. */}
      {subTab === 'tva' && <DgiTvaView canModify={canModify} taxpayers={taxpayers} actor={actor} />}

      {/* Impôt sur les bénéfices et profits (grandes et moyennes entreprises). */}
      {subTab === 'ibp' && <DgiIbpView canModify={canModify} taxpayers={taxpayers} actor={actor} />}

      {/* Déclaration de l'IBP à charge des petites entreprises. */}
      {subTab === 'ibpPetites' && <DgiIbpPetitesView canModify={canModify} taxpayers={taxpayers} actor={actor} />}

      {/* Bordereau de versement d’acompte provisionnel. */}
      {subTab === 'acompte' && <DgiAcompteView canModify={canModify} taxpayers={taxpayers} actor={actor} />}

      {/* Bordereau de versement du solde de l’IBP à charge des petites entreprises. */}
      {subTab === 'soldeIbpPetites' && <DgiSoldeIbpPetitesView canModify={canModify} taxpayers={taxpayers} actor={actor} />}

      {/* Déclaration de l’impôt forfaitaire à charge des micro-entreprises en matière d’IBP. */}
      {subTab === 'ibpMicro' && <DgiIbpMicroView canModify={canModify} taxpayers={taxpayers} actor={actor} />}
    </div>
  );
};
