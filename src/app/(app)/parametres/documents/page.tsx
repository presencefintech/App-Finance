import { redirect } from 'next/navigation';
import { can, MANAGER_ROLES } from '@/lib/permissions';
import { Forbidden } from '@/components/forbidden';
import { canAccessPath } from '@/lib/navigation';
import { Card } from '@/components/ui/card';
import { EntityIdentityForm } from '@/components/entity-identity-form';
import { SettingsNav } from '@/components/settings-nav';
import { getCurrentUser } from '@/server/auth';
import { listEntities } from '@/server/modules/entities/service';
import { getEntityIdentity } from '@/server/modules/entities/identity';

export default async function DocumentsPage() {
  const user = await getCurrentUser();
  if (!user) redirect('/login');
  if (!canAccessPath('/parametres', user.roles)) return <Forbidden />;
  if (!user.roles.some((r) => MANAGER_ROLES.includes(r.role))) return <Card>Cette page est réservée aux administrateurs et directeurs.</Card>;
  const entities = (await listEntities(user)).filter((e) => can(user.roles, 'settings.manage', e.id));
  const identities = await Promise.all(entities.map((e) => getEntityIdentity(user, e.id)));
  return (
    <>
      <SettingsNav current="/parametres/documents" />
      <div className="grid gap-6 lg:grid-cols-2">
        {identities.map((identity) => <EntityIdentityForm key={identity.entityId} identity={identity} />)}
      </div>
    </>
  );
}
