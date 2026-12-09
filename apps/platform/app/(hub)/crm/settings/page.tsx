import { redirect } from 'next/navigation';

/* Lot CR-UI.1: until the ClientDesk settings of CR-UI.9 (ClientDeskSettings), Setări opens
   „Automatizări”, its only page so far (as EasyBook's Setări led to „Servicii”). */
export default function CrmSettingsRedirect(): never {
  redirect('/crm/settings/automations');
}
