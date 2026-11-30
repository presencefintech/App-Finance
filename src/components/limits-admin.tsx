'use client';

import { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { api } from '@/lib/api';
import { Card, CardTitle } from '@/components/ui/card';
import { Button, ErrorText, Field, inputClass } from '@/components/ui/form';
import { StatusBadge } from '@/components/ui/status-badge';
import { useStepUp } from '@/components/providers';
import { formatMoney } from '@/lib/money';

interface Limit { entityId: string; role: 'CONTROLLER' | 'DIRECTOR'; currency: 'USD' | 'CDF'; maxAmount: string | null; isDefault: boolean }
interface Threshold { entityId: string; currency: 'USD' | 'CDF'; minAmount: string | null }
interface DirectLimit { entityId: string; currency: 'USD' | 'CDF'; maxAmount: string | null }
interface Setting { key: string; value: string; default: string }

const SETTING_LABELS: Record<string, string> = {
  allowSameApproverCashier: 'Autoriser l’approbateur à décaisser la même demande (équipe trop petite) — tracé dans l’audit',
  advanceAlertDays: 'Alerte sur les avances ouvertes depuis plus de … jours',
};

export function LimitsAdmin({ entities }: { entities: { id: string; name: string }[] }) {
  const qc = useQueryClient();
  const withStepUp = useStepUp();
  const [entityId, setEntityId] = useState(entities[0]?.id ?? '');
  const [edit, setEdit] = useState<Record<string, string>>({});

  const limits = useQuery({ queryKey: ['limits', entityId], queryFn: () => api<{ data: Limit[] }>(`/settings/approval-limits?entityId=${entityId}`) });
  const settings = useQuery({ queryKey: ['app-settings'], queryFn: () => api<{ data: Setting[] }>('/settings/app') });

  const saveLimit = useMutation({
    mutationFn: (l: Limit) => withStepUp(() => api('/settings/approval-limits', { method: 'PUT', body: { entityId, role: l.role, currency: l.currency, maxAmount: edit[`${l.role}-${l.currency}`] } })),
    onSuccess: () => { setEdit({}); qc.invalidateQueries({ queryKey: ['limits'] }); },
  });
  const [thr, setThr] = useState<Record<string, string>>({});
  const thresholds = useQuery({ queryKey: ['evidence-thresholds', entityId], queryFn: () => api<{ data: Threshold[] }>(`/evidence-thresholds?entityId=${entityId}`) });
  const saveThreshold = useMutation({
    mutationFn: (v: { currency: 'USD' | 'CDF'; minAmount: string | null }) =>
      withStepUp(() => api('/evidence-thresholds', { method: 'PUT', body: { entityId, ...v } })),
    onSuccess: () => { setThr({}); qc.invalidateQueries({ queryKey: ['evidence-thresholds'] }); },
  });
  const [direct, setDirect] = useState<Record<string, string>>({});
  const directLimits = useQuery({ queryKey: ['direct-expense-limits', entityId], queryFn: () => api<{ data: DirectLimit[] }>(`/direct-expense-limits?entityId=${entityId}`) });
  const saveDirect = useMutation({
    mutationFn: (v: { currency: 'USD' | 'CDF'; maxAmount: string | null }) =>
      withStepUp(() => api('/direct-expense-limits', { method: 'PUT', body: { entityId, ...v } })),
    onSuccess: () => { setDirect({}); qc.invalidateQueries({ queryKey: ['direct-expense-limits'] }); },
  });
  const saveSetting = useMutation({
    mutationFn: (v: { key: string; value: string }) => withStepUp(() => api('/settings/app', { method: 'PUT', body: v })),
    onSuccess: () => qc.invalidateQueries({ queryKey: ['app-settings'] }),
  });

  return (
    <div className="grid gap-6">
      <Card>
        <CardTitle>Plafonds d’approbation</CardTitle>
        <Field label="Entité">
          <select className={`${inputClass} max-w-xs`} value={entityId} onChange={(e) => setEntityId(e.target.value)}>
            {entities.map((e) => <option key={e.id} value={e.id}>{e.name}</option>)}
          </select>
        </Field>
        <table className="w-full max-w-2xl text-sm">
          <thead className="text-left text-xs text-muted"><tr><th className="pb-2">Rôle</th><th>Devise</th><th>Plafond</th><th /></tr></thead>
          <tbody className="divide-y divide-border">
            {limits.data?.data.map((l) => {
              const k = `${l.role}-${l.currency}`;
              return (
                <tr key={k}>
                  <td className="py-2">{l.role === 'CONTROLLER' ? 'Contrôleuse' : 'Direction'}</td>
                  <td>{l.currency}</td>
                  <td>
                    {l.maxAmount ? formatMoney(l.maxAmount, l.currency) : 'Illimité'} {l.isDefault && <StatusBadge>par défaut</StatusBadge>}
                  </td>
                  <td className="py-2 text-right">
                    <input
                      className={`${inputClass} mr-2 inline-block w-32`} placeholder="Nouveau plafond" inputMode="decimal"
                      value={edit[k] ?? ''} onChange={(e) => setEdit({ ...edit, [k]: e.target.value.replace(',', '.') })}
                    />
                    <Button variant="ghost" disabled={!edit[k] || saveLimit.isPending} onClick={() => saveLimit.mutate(l)}>Enregistrer</Button>
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
        <p className="mt-3 text-xs text-muted">Modifier un plafond demande une confirmation par code 2FA et est tracé dans le journal d’audit.</p>
        <ErrorText>{saveLimit.error?.message}</ErrorText>
      </Card>

      <Card>
        <CardTitle>Dépenses sans demande de fonds</CardTitle>
        <p className="mb-3 text-sm text-muted">
          Montant maximal qu’on peut dépenser sans demande de fonds approuvée, pour l’entité « {entities.find((e) => e.id === entityId)?.name} »
          (dépense, sortie de caisse ou avance saisie à la main). À 0, toute dépense exige une demande. Les frais bancaires et les
          transferts ne sont pas concernés.
        </p>
        <table className="w-full max-w-2xl text-sm">
          <thead className="text-left text-xs text-muted"><tr><th className="pb-2">Devise</th><th>Maximum actuel</th><th /></tr></thead>
          <tbody className="divide-y divide-border">
            {directLimits.data?.data.map((t) => (
              <tr key={t.currency}>
                <td className="py-2">{t.currency}</td>
                <td>{t.maxAmount ? formatMoney(t.maxAmount, t.currency) : 'Aucune limite'}</td>
                <td className="py-2 text-right">
                  <input
                    className={`${inputClass} mr-2 inline-block w-32`} placeholder="Nouveau maximum" inputMode="decimal"
                    value={direct[t.currency] ?? ''} onChange={(e) => setDirect({ ...direct, [t.currency]: e.target.value.replace(',', '.') })}
                  />
                  <Button variant="ghost" disabled={!direct[t.currency] || saveDirect.isPending} onClick={() => saveDirect.mutate({ currency: t.currency, maxAmount: direct[t.currency]! })}>Enregistrer</Button>
                  {t.maxAmount && <Button variant="ghost" disabled={saveDirect.isPending} onClick={() => saveDirect.mutate({ currency: t.currency, maxAmount: null })}>Retirer</Button>}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
        <ErrorText>{saveDirect.error?.message}</ErrorText>
      </Card>

      <Card>
        <CardTitle>Justificatifs obligatoires</CardTitle>
        <p className="mb-3 text-sm text-muted">
          À partir de ce montant, une recette ou une dépense de l’entité « {entities.find((e) => e.id === entityId)?.name} » ne s’enregistre
          qu’avec un justificatif joint (facture, reçu). Sans seuil, le justificatif reste facultatif. Les transferts ne sont pas concernés.
        </p>
        <table className="w-full max-w-2xl text-sm">
          <thead className="text-left text-xs text-muted"><tr><th className="pb-2">Devise</th><th>Seuil actuel</th><th /></tr></thead>
          <tbody className="divide-y divide-border">
            {thresholds.data?.data.map((t) => (
              <tr key={t.currency}>
                <td className="py-2">{t.currency}</td>
                <td>{t.minAmount ? formatMoney(t.minAmount, t.currency) : 'Aucun (facultatif)'}</td>
                <td className="py-2 text-right">
                  <input
                    className={`${inputClass} mr-2 inline-block w-32`} placeholder="Nouveau seuil" inputMode="decimal"
                    value={thr[t.currency] ?? ''} onChange={(e) => setThr({ ...thr, [t.currency]: e.target.value.replace(',', '.') })}
                  />
                  <Button variant="ghost" disabled={!thr[t.currency] || saveThreshold.isPending} onClick={() => saveThreshold.mutate({ currency: t.currency, minAmount: thr[t.currency]! })}>Enregistrer</Button>
                  {t.minAmount && <Button variant="ghost" disabled={saveThreshold.isPending} onClick={() => saveThreshold.mutate({ currency: t.currency, minAmount: null })}>Retirer</Button>}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
        <ErrorText>{saveThreshold.error?.message}</ErrorText>
      </Card>

      <Card>
        <CardTitle>Règles</CardTitle>
        <ul className="divide-y divide-border text-sm">
          {settings.data?.data.map((s) => (
            <li key={s.key} className="flex items-center justify-between gap-4 py-3">
              <span className="max-w-xl">{SETTING_LABELS[s.key] ?? s.key}</span>
              {s.key === 'allowSameApproverCashier' ? (
                <Button variant={s.value === 'true' ? 'danger' : 'ghost'} onClick={() => saveSetting.mutate({ key: s.key, value: s.value === 'true' ? 'false' : 'true' })}>
                  {s.value === 'true' ? 'Activé — désactiver' : 'Désactivé — activer'}
                </Button>
              ) : (
                <input
                  className={`${inputClass} w-24`} defaultValue={s.value} inputMode="numeric"
                  onBlur={(e) => e.target.value !== s.value && saveSetting.mutate({ key: s.key, value: e.target.value })}
                />
              )}
            </li>
          ))}
        </ul>
        <ErrorText>{saveSetting.error?.message}</ErrorText>
      </Card>
    </div>
  );
}
