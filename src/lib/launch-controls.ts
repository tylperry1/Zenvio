import { getPool, databaseConfigured } from "./db";
export const launchDefaults = { signupEnabled:true, waitlistEnabled:true, invitationOnly:false, checkoutEnabled:false, maintenance:false, bannerEnabled:false, banner:"Zenvio is open for new workspaces", launchDate:"2026-11-16", features:{smartCards:true,growth:true,assistant:true} };
export type LaunchControls = typeof launchDefaults;
export function publicRegistrationOpen(controls: LaunchControls) {
  return controls.signupEnabled && !controls.invitationOnly && !controls.maintenance;
}
export async function launchControls():Promise<LaunchControls>{
 // Without a database no account can be created, so signup is reported closed
 // and no page offers a form that cannot work. With a database the stored
 // settings decide, and signup stays open unless an admin closes it.
 if(!databaseConfigured())return {...launchDefaults,signupEnabled:false};
 const row=(await getPool().query("SELECT value FROM private.platform_settings WHERE key='launch_controls'")).rows[0]?.value;
 return {...launchDefaults,...row,features:{...launchDefaults.features,...row?.features}};
}
export async function sandboxAccepted(){
 if(!databaseConfigured())return false;
 return Boolean((await getPool().query("SELECT 1 FROM private.operation_log WHERE action='stripe_sandbox_acceptance_passed' AND details->>'scope'='subscription_lifecycle' AND created_at>now()-interval '30 days' LIMIT 1")).rowCount);
}
/** Full application acceptance is distinct from the synthetic provider runner. */
export async function billingLifecycleAccepted(){
 if(!databaseConfigured())return false;
 return Boolean((await getPool().query("SELECT 1 FROM private.operation_log WHERE action='billing_lifecycle_acceptance_passed' AND details->>'scope'='application_subscription_lifecycle' AND created_at>now()-interval '30 days' LIMIT 1")).rowCount);
}
