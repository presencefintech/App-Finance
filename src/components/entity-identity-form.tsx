'use client';

import { useState } from 'react';
import { useRouter } from 'next/navigation';
import { useMutation } from '@tanstack/react-query';
import { api } from '@/lib/api';
import { Card, CardTitle } from '@/components/ui/card';
import { Button, ErrorText, Field, inputClass } from '@/components/ui/form';

interface Identity {
  entityId: string; name: string; legalName: string | null; address: string | null; logoDataUrl: string | null;
}

/** En-tête imprimé sur les documents d'une entité. */
export function EntityIdentityForm({ identity }: { identity: Identity }) {
  const router = useRouter();
  const [legalName, setLegalName] = useState(identity.legalName ?? '');
  const [address, setAddress] = useState(identity.address ?? '');
  /** undefined = logo inchangé, null = à retirer. */
  const [logo, setLogo] = useState<string | null | undefined>(undefined);
  const [fileError, setFileError] = useState('');
  const preview = logo === undefined ? identity.logoDataUrl : logo;

  const save = useMutation({
    mutationFn: () => api(`/entities/${identity.entityId}/identity`, { method: 'PUT', body: { legalName, address, logo } }),
    onSuccess: () => { setLogo(undefined); router.refresh(); },
  });

  function pick(file: File | undefined) {
    setFileError('');
    if (!file) return;
    if (file.size > 1024 * 1024) return setFileError('Logo trop lourd (1 Mo maximum)');
    const reader = new FileReader();
    reader.onload = () => setLogo(String(reader.result));
    reader.readAsDataURL(file);
  }

  return (
    <Card>
      <CardTitle>{identity.name}</CardTitle>
      <form onSubmit={(e) => { e.preventDefault(); save.mutate(); }}>
        <Field label="Raison sociale" hint={`Si vide : ${identity.name}`}>
          <input className={inputClass} maxLength={160} value={legalName} onChange={(e) => setLegalName(e.target.value)} />
        </Field>
        <Field label="Adresse">
          <textarea className={inputClass} rows={2} maxLength={300} value={address} onChange={(e) => setAddress(e.target.value)} />
        </Field>
        <Field label="Logo" hint="PNG ou JPEG, 1 Mo maximum">
          <input type="file" accept="image/png,image/jpeg" className={inputClass} onChange={(e) => pick(e.target.files?.[0])} />
        </Field>
        {preview && (
          <div className="mb-4 flex items-center gap-3">
            {/* eslint-disable-next-line @next/next/no-img-element -- data URL, rien à optimiser */}
            <img src={preview} alt="Logo" className="h-20 w-20 rounded border border-border bg-white object-contain" />
            <Button type="button" variant="ghost" onClick={() => setLogo(null)}>Retirer le logo</Button>
          </div>
        )}
        <ErrorText>{fileError || save.error?.message}</ErrorText>
        <div className="flex flex-wrap items-center gap-3">
          <Button type="submit" disabled={save.isPending}>{save.isPending ? 'Enregistrement…' : 'Enregistrer'}</Button>
          <a href={`/api/v1/entities/${identity.entityId}/blank-slips`} className="text-sm text-primary hover:underline">
            Télécharger les bons vierges
          </a>
          {save.isSuccess && <span className="text-sm text-muted">Enregistré.</span>}
        </div>
      </form>
    </Card>
  );
}
