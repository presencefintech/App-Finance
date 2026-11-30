'use client';

import { useId, useState } from 'react';
import { Plus, X } from 'lucide-react';
import { Button } from '@/components/ui/form';

/**
 * Bouton « + Nouvelle … » en haut d'une page ; le formulaire ne s'affiche qu'à la demande, la liste reste visible.
 * Une fois ouvert il reste monté (seulement masqué) : refermer par erreur ne fait pas perdre la saisie.
 */
export function CreatePanel({ label, children }: { label: string; children: React.ReactNode }) {
  const [open, setOpen] = useState(false);
  const [mounted, setMounted] = useState(false);
  const panelId = useId();

  return (
    <div>
      <div className="flex justify-end">
        <Button
          type="button" variant={open ? 'ghost' : 'primary'} aria-expanded={open} aria-controls={panelId}
          className="inline-flex w-full items-center justify-center gap-2 sm:w-auto"
          onClick={() => { setOpen(!open); setMounted(true); }}
        >
          {open ? <X className="size-4" aria-hidden /> : <Plus className="size-4" aria-hidden />}
          {open ? 'Fermer' : label}
        </Button>
      </div>
      <div id={panelId} hidden={!open} className="mt-4">{mounted && children}</div>
    </div>
  );
}
