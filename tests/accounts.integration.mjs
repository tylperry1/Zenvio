// Run only against an isolated local Postgres database and a running test server.
import assert from 'node:assert/strict';
import {Pool} from 'pg';
import {SELLABLE_PLANS} from '../src/lib/pricing-catalog.mjs';
const origin=process.env.TEST_APP_URL||'http://localhost:3000';
const connection=process.env.TEST_DATABASE_URL;
if(!connection || !['localhost','127.0.0.1'].includes(new URL(connection).hostname))throw new Error('An isolated local TEST_DATABASE_URL is required');
const db=new Pool({connectionString:connection});
const secret='A-test-password-with-12-characters!';
const accounts={owner:'owner@example.com',member:'member@example.com'};
async function request(path,{method='GET',data,cookie,originHeader=origin}={}){
 const r=await fetch(origin+path,{method,headers:{'Content-Type':'application/json',Origin:originHeader,...(cookie?{Cookie:cookie}:{})},...(data?{body:JSON.stringify(data)}:{})});
 const json=await r.json().catch(()=>null);
 const cookies=r.headers.getSetCookie().map(x=>x.split(';')[0]).join('; ');
 return {status:r.status,data:json,cookie:cookies};
}
const auth=(data,cookie)=>request('/api/auth',{method:'POST',data,cookie});
try {
 await db.query("UPDATE private.platform_settings SET value=value||'{\"visible\":true}'::jsonb WHERE key='marketplace'");
 assert.equal((await request('/api/config')).data.accounts,true);
 assert.equal((await request('/api/admin')).status,401);
 assert.equal((await request('/api/workspace')).status,401);
 assert.equal((await auth({action:'sign-up',acceptTerms:true,email:accounts.owner,name:'Owner',password:secret})).status,403);
 assert.equal((await request('/api/owner/setup',{method:'POST',data:{token:'bad',name:'Owner',password:secret}})).status,403);
 const ownerData={token:process.env.TEST_OWNER_TOKEN,name:'Owner',password:secret};
 const setup=await request('/api/owner/setup',{method:'POST',data:ownerData});
 assert.equal(setup.status,200,JSON.stringify(setup.data));
 assert.equal((await request('/api/owner/setup',{method:'POST',data:ownerData})).status,409);
 const owner=await auth({action:'sign-in',email:accounts.owner,password:secret});
 assert.equal(owner.status,200,JSON.stringify(owner.data));assert.equal(owner.data.redirectTo,'/admin');assert(owner.cookie);
 assert.equal((await request('/api/admin',{cookie:owner.cookie})).status,200);
 const insights=await request('/api/admin?view=insights',{cookie:owner.cookie});
 assert.equal(insights.status,200,JSON.stringify(insights.data));
 assert.equal(insights.data.daily.length,14);
 assert.equal(insights.data.metrics.new_accounts_30d,1);
 assert.equal(insights.data.services.account_email,false);

 const member=await auth({action:'sign-up',acceptTerms:true,email:accounts.member,name:'Member',password:secret});
 assert.equal(member.status,200,JSON.stringify(member.data));assert(member.cookie);
 const workspace=await request('/api/workspace',{cookie:member.cookie});
 assert.equal(workspace.status,200,JSON.stringify(workspace.data));assert.equal(workspace.data.platformRole,'member');
 assert.equal(workspace.data.availability.length,7);assert.equal(workspace.data.events.length,1);
 assert.equal((await request('/api/admin',{cookie:member.cookie})).status,403);
 assert.equal((await request('/api/auth/sign-up/email',{method:'POST',data:{email:'bypass@example.com',password:secret,name:'Bypass'}})).status,405);
 const ownerWorkspace=await request('/api/workspace',{cookie:owner.cookie});
 const ownerEvent=ownerWorkspace.data.events[0];
 await request('/api/workspace',{method:'POST',cookie:member.cookie,data:{action:'toggle-event',id:ownerEvent.id,active:false}});
 assert.equal((await db.query('select active from public.event_types where id=$1',[ownerEvent.id])).rows[0].active,true);
 assert.equal((await request('/api/workspace',{method:'POST',cookie:member.cookie,originHeader:'https://untrusted.example',data:{action:'toggle-event',id:ownerEvent.id,active:false}})).status,403);
 const {profile,events}=workspace.data;const event=events[0];
 const qs=`host=${profile.slug}&event=${event.slug}`;
 let available;
 for(let n=1;n<8;n++){
  const day=new Date(Date.now()+n*86400000).toISOString().slice(0,10);
  const response=await request(`/api/book?${qs}&date=${day}`);
  assert.equal(response.status,200,JSON.stringify(response.data));
  if(response.data.slots.length){available=response.data.slots[0];break;}
 }
 assert(available);
 const details={host:profile.slug,event:event.slug,starts_at:available,name:'Test Guest',email:'guest@example.com',phone:'513-555-0123',company:'Guest Studio',purpose:'Discuss the upcoming project'};
 const results=await Promise.all([1,2].map(()=>request('/api/book',{method:'POST',data:details})));
 assert.deepEqual(results.map(x=>x.status).sort(),[201,409]);
 const booking=results.find(x=>x.status===201).data;
 assert(booking.cancel_token);
 const saved=await request('/api/workspace',{cookie:member.cookie});
 assert.equal(saved.data.bookings.length,1);assert.equal(saved.data.contacts.length,1);
 assert.equal(saved.data.bookings[0].guest_phone,'+15135550123');assert.equal(saved.data.bookings[0].guest_company,details.company);assert.equal(saved.data.bookings[0].meeting_purpose,details.purpose);assert.equal(saved.data.contacts[0].company,details.company);
 const bookedInsights=await request('/api/admin?view=insights',{cookie:owner.cookie});
 assert.equal(bookedInsights.data.metrics.confirmed_bookings,1);
 assert.equal(bookedInsights.data.daily.reduce((sum,d)=>sum+Number(d.bookings),0),1);

 assert(!JSON.stringify(saved.data).includes(booking.cancel_token));
 assert.equal((await request('/api/cancel',{method:'POST',data:{token:booking.cancel_token}})).status,200);
 assert.equal((await db.query('select status from bookings where id=$1',[booking.id])).rows[0].status,'cancelled');
 const cancelledInsights=await request('/api/admin?view=insights',{cookie:owner.cookie});
 assert.equal(cancelledInsights.data.metrics.cancelled_bookings,1);

 const adminChange={action:'event-status',eventId:event.id,active:false,reason:'Integration test pause'};
 assert.equal((await request('/api/admin',{method:'POST',cookie:owner.cookie,data:adminChange})).status,200);
 assert.equal((await request(`/api/book?${qs}`)).status,404);
 const audit=await request('/api/admin?view=audit',{cookie:owner.cookie});assert(audit.data.entries.some(x=>x.action==='event_paused'));
 const detail=await request('/api/admin?account='+profile.id,{cookie:owner.cookie});assert.equal(detail.status,200);

 // Public profiles expose only host introduction and currently bookable types.
 const saveProfile=await request('/api/workspace',{method:'POST',cookie:member.cookie,data:{action:'profile',name:'Member',slug:profile.slug,timezone:'America/New_York',bio:'A friendly introduction',headline:'Independent consultant',company:'Test Studio',accent_color:'#151B38'}});
 assert.equal(saveProfile.status,200);
 const publicProfile=await request('/api/profile?host='+profile.slug);
 assert.equal(publicProfile.status,200);
 assert.equal(publicProfile.data.profile.headline,'Independent consultant');
 assert.equal(publicProfile.data.events.length,0); // paused by admin
 assert(!JSON.stringify(publicProfile.data).includes(accounts.member));
 assert(!('id' in publicProfile.data.profile));
 assert.equal((await request('/api/profile?host=missing-profile')).status,404);
 const forbiddenDelete=await request('/api/workspace',{method:'POST',cookie:member.cookie,data:{action:'delete-event',id:ownerEvent.id}});
 assert.equal(forbiddenDelete.status,404);
 assert.equal((await request('/api/workspace',{method:'POST',cookie:member.cookie,originHeader:'https://untrusted.example',data:{action:'delete-event',id:event.id}})).status,403);
 assert.equal((await request('/api/admin',{method:'POST',cookie:owner.cookie,data:{...adminChange,active:true,reason:'Resume for booking preservation test'}})).status,200);
 const bookedAgain=await request('/api/book',{method:'POST',data:{...details,email:'secondguest@example.com'}});
 assert.equal(bookedAgain.status,201);
 const deleted=await request('/api/workspace',{method:'POST',cookie:member.cookie,data:{action:'delete-event',id:event.id}});
 assert.equal(deleted.status,200,JSON.stringify(deleted.data));
 assert(deleted.data.message.includes('deleted'));
 assert.equal((await request('/api/profile?host='+profile.slug)).data.events.length,0);
 assert.equal((await request('/api/book?'+qs)).status,404);
 assert.equal((await request('/api/book',{method:'POST',data:details})).status,404);
 const afterDelete=await request('/api/workspace',{cookie:member.cookie});
 assert(afterDelete.data.events.find(e=>e.id===event.id).deleted_at);
 assert.equal(afterDelete.data.bookings.find(b=>b.id===bookedAgain.data.id).status,'confirmed');
 assert.equal((await request('/api/workspace',{method:'POST',cookie:member.cookie,data:{action:'toggle-event',id:event.id,active:true}})).status,404);
 assert.equal((await request('/api/admin',{method:'POST',cookie:owner.cookie,data:{...adminChange,active:true}})).status,404);
 assert.equal((await request('/api/cancel',{method:'POST',data:{token:bookedAgain.data.cancel_token}})).status,200);
 assert.equal((await request('/api/workspace',{method:'POST',cookie:member.cookie,data:{action:'delete-event',id:event.id}})).status,404);
 const replacement=await request('/api/workspace',{method:'POST',cookie:member.cookie,data:{action:'event',title:'A fresh discovery call',slug:event.slug,description:'New appointment type',duration:30,buffer:15,location:'Phone call',color:'#365CFF',active:true}});
 assert.equal(replacement.status,200,JSON.stringify(replacement.data));
 assert.equal((await request('/api/profile?host='+profile.slug)).data.events[0].title,'A fresh discovery call');
 assert.equal((await db.query('select active from event_types where id=$1',[event.id])).rows[0].active,false);
 // Platform operations remain admin-only, and saved credentials never come back to clients.
 assert.equal((await request('/api/admin/operations')).status,401);
 assert.equal((await request('/api/admin/operations',{cookie:member.cookie})).status,403);
 const ops=await request('/api/admin/operations',{cookie:owner.cookie});assert.equal(ops.status,200,JSON.stringify(ops.data));
 assert.equal(ops.data.health.database.ok,true);
 // Pricing moved out of the operations payload; the canonical catalog is served
 // by the dedicated admin pricing endpoint.
 const pricing=await request('/api/admin/pricing',{cookie:owner.cookie});
 assert.equal(pricing.status,200,JSON.stringify(pricing.data));
 assert.deepEqual(pricing.data.catalog.plans.map(p=>p.id),SELLABLE_PLANS.map(p=>p.id));
 const credential='isolated-provider-secret-for-test';
 assert.equal((await request('/api/admin/operations',{method:'POST',cookie:owner.cookie,data:{action:'integration',key:'GOOGLE_CLIENT_SECRET',value:credential}})).status,200);
 const masked=await request('/api/admin/operations',{cookie:owner.cookie});assert(!JSON.stringify(masked.data).includes(credential));
 const encrypted=await db.query("SELECT ciphertext FROM private.integration_secrets WHERE key='GOOGLE_CLIENT_SECRET'");assert(!encrypted.rows[0].ciphertext.includes(credential));
 assert.equal((await request('/api/admin/operations',{method:'POST',cookie:owner.cookie,data:{action:'integration',key:'DATABASE_URL',value:'forbidden'}})).status,400);
 // Prices are code-owned by the unified catalog: the legacy pricing mutation is
 // rejected and no request can alter the public price list below.
 assert.equal((await request('/api/admin/operations',{method:'POST',cookie:owner.cookie,data:{action:'pricing',plans:[]}})).status,400);
 const publicPrices=(await request('/api/pricing')).data;
 assert.equal('catalogVersion' in publicPrices,false);
 assert.deepEqual(publicPrices.plans.map(p=>[p.id,p.monthly]),[['free',0],['starter',999],['professional',1999],['business',3499],['enterprise',null]]);
 assert.equal(publicPrices.extraSeat.monthly,500);
 assert.equal(publicPrices.enrollment.enabled,false);
 assert.deepEqual(publicPrices.enrollment.plans,[]);
 assert.equal((await request('/api/billing',{cookie:member.cookie})).data.subscription.plan,'free');
 assert.equal((await request('/api/marketplace',{cookie:member.cookie})).status,200);
 assert.equal((await request('/api/calendars',{method:'POST',cookie:member.cookie,data:{action:'connect'}})).status,200);
 const feed=(await request('/api/calendars',{cookie:member.cookie})).data.feed;
 const calendar=await fetch(origin+'/api/calendars/feed?token='+feed.token);assert.equal(calendar.status,200);
 const ics=await calendar.text();assert(ics.startsWith('BEGIN:VCALENDAR'));assert(!ics.includes('guest@example.com'));assert(!ics.includes('secondguest@example.com'));
 assert.equal((await request('/api/calendars',{method:'POST',cookie:member.cookie,data:{action:'rotate'}})).status,200);
 assert.equal((await fetch(origin+'/api/calendars/feed?token='+feed.token)).status,404);
 assert.equal((await request('/api/calendars',{method:'POST',cookie:member.cookie,data:{action:'disconnect'}})).status,200);
 const sharp=(await import('sharp')).default;
 const image=await sharp({create:{width:20,height:20,channels:3,background:'#365CFF'}}).png().toBuffer();
 const photo=await fetch(origin+'/api/profile/photo',{method:'POST',headers:{Origin:origin,Cookie:member.cookie,'Content-Type':'image/png'},body:image});assert.equal(photo.status,200,await photo.text());
 const publicPhoto=await fetch(origin+'/api/profile/photo?host='+profile.slug);assert.equal(publicPhoto.status,200);assert.equal(publicPhoto.headers.get('content-type'),'image/webp');
 const invalidPhoto=await fetch(origin+'/api/profile/photo',{method:'POST',headers:{Origin:origin,Cookie:member.cookie},body:'<svg onload="alert(1)"/>'});assert.equal(invalidPhoto.status,400);
 assert.equal((await fetch(origin+'/api/profile/photo',{method:'DELETE',headers:{Origin:origin,Cookie:member.cookie}})).status,200);
 assert.equal((await fetch(origin+'/api/profile/photo?host='+profile.slug)).status,404);
 console.log('PASS: encrypted integration settings, masked credentials, protected admin controls, shared pricing, billing defaults, marketplace readiness, calendar feed rotation/revocation, photo upload/re-encoding/removal.');
 assert.equal((await request('/api/admin/subscriptions')).status,401);
 assert.equal((await request('/api/admin/subscriptions',{cookie:member.cookie})).status,403);
 const subscriptionList=await request('/api/admin/subscriptions?search=member',{cookie:owner.cookie});assert.equal(subscriptionList.status,200);assert.equal(subscriptionList.data.total,1);assert.equal(subscriptionList.data.accounts[0].email,accounts.member);
 const freeList=await request('/api/admin/subscriptions?filter=free',{cookie:owner.cookie});assert.equal(freeList.data.total,2);
 assert.equal((await request('/api/admin/subscriptions?filter=invalid',{cookie:owner.cookie})).status,400);
 assert.equal((await request('/api/billing?view=invoices',{cookie:member.cookie})).data.invoices.length,0);
 assert.equal((await request('/api/billing',{method:'POST',cookie:member.cookie,data:{action:'checkout',plan:'pro',period:'monthly'}})).status,503);
 assert.equal((await db.query('SELECT count(*)::int AS n FROM private.subscriptions')).rows[0].n,0);
 assert.equal((await request('/api/admin/marketplace')).status,401);
 assert.equal((await request('/api/admin/marketplace',{cookie:member.cookie})).status,403);
 const supplierInput={action:'supplier',name:'Isolated Test Printer',website:'https://example.com',contact_email:'supplier@example.com',fulfillment:'dropship',lead_time:'3 business days',notes:'Private supplier terms',active:true};
 assert.equal((await request('/api/admin/marketplace',{method:'POST',cookie:owner.cookie,originHeader:'https://untrusted.example',data:supplierInput})).status,403);
 assert.equal((await request('/api/admin/marketplace',{method:'POST',cookie:owner.cookie,data:{...supplierInput,website:'javascript:alert(1)'}})).status,400);
 assert.equal((await request('/api/admin/marketplace',{method:'POST',cookie:owner.cookie,data:supplierInput})).status,200);
 const suppliers=await request('/api/admin/marketplace',{cookie:owner.cookie});assert.equal(suppliers.status,200);assert.equal(suppliers.data.suppliers.find(s=>s.name===supplierInput.name)?.notes,supplierInput.notes);assert.equal(suppliers.data.settings.checkoutEnabled,false);
 assert.equal((await request('/api/admin/marketplace',{cookie:owner.cookie})).data.products.filter(p=>!p.is_demo).length,0);
 assert.equal((await request('/api/admin/marketplace',{method:'POST',cookie:owner.cookie,data:{...supplierInput,id:suppliers.data.suppliers.find(s=>s.name===supplierInput.name).id,active:false}})).status,200);
 assert.equal((await request('/api/admin/marketplace',{cookie:owner.cookie})).data.suppliers.find(s=>s.name===supplierInput.name).active,false);
 assert.equal((await request('/api/admin/marketplace',{method:'POST',cookie:member.cookie,data:supplierInput})).status,403);
 const nativeProduct={action:'product',sku:'TEST-CARDS-250',title:'Isolated business card pack',description:'A test-only product',category:'Printed materials',price_cents:2500,cost_cents:900,shipping_cents:300,minimum_quantity:1,stock:5,supplier_id:'',supplier_sku:'PRIVATE-SKU',fulfillment:'wholesale',lead_time:'3 days',status:'draft'};
 const productCreated=await request('/api/admin/marketplace',{method:'POST',cookie:owner.cookie,data:nativeProduct});assert.equal(productCreated.status,200,JSON.stringify(productCreated.data));
 assert.equal((await request('/api/marketplace',{cookie:member.cookie})).data.products.filter(p=>!p.is_demo).length,0);
 const privateProduct=(await request('/api/admin/marketplace',{cookie:owner.cookie})).data.products[0];
 const publish=await request('/api/admin/marketplace',{method:'POST',cookie:owner.cookie,data:{...nativeProduct,id:privateProduct.id,revision:privateProduct.revision,status:'active'}});assert.equal(publish.status,200,JSON.stringify(publish.data));
 assert.equal((await request('/api/admin/marketplace',{method:'POST',cookie:owner.cookie,data:{...nativeProduct,id:privateProduct.id,revision:privateProduct.revision,status:'active'}})).status,409);
 const publicCatalog=await request('/api/marketplace',{cookie:member.cookie});assert.equal(publicCatalog.data.products[0].title,nativeProduct.title);assert(!('cost_cents' in publicCatalog.data.products[0]));assert(!JSON.stringify(publicCatalog.data).includes('PRIVATE-SKU'));
 assert.equal((await request('/api/marketplace',{method:'POST',cookie:member.cookie,data:{lines:[{productId:privateProduct.id,quantity:1}]}})).status,503);
 assert.equal((await request('/api/marketplace/orders',{cookie:member.cookie})).data.orders.length,0);
 assert.equal((await request('/api/admin/marketplace',{method:'POST',cookie:owner.cookie,data:{action:'settings',checkoutEnabled:true}})).status,409);
 const professionalHealth=await request('/api/admin/operations',{cookie:owner.cookie});assert(professionalHealth.data.healthDetails.migrationCount>=10);
 console.log('PASS: admin supplier creation/editing, provider readiness, private supplier access, origin checks, and detailed system health.');
 assert.equal((await request('/api/calendars/google')).status,401);
 const googleReady=await request('/api/calendars/google',{cookie:member.cookie});assert.equal(googleReady.status,200);assert.equal(googleReady.data.configured,false);assert.equal(googleReady.data.connection,null);assert.equal(googleReady.data.jobs.pending,0);
 assert.equal((await request('/api/calendars/google',{method:'POST',cookie:member.cookie,originHeader:'https://untrusted.example',data:{action:'connect'}})).status,403);
 assert.equal((await request('/api/calendars/google',{method:'POST',cookie:member.cookie,data:{action:'connect'}})).status,503);
 assert.equal((await request('/api/calendars/google',{method:'POST',cookie:member.cookie,data:{action:'settings',checkConflicts:true,syncEvents:true}})).status,409);
 assert.equal((await request('/api/calendars/google/retry')).status,401);
 const hashed=(await db.query('select password from account')).rows;assert(hashed.every(x=>x.password && x.password!==secret));
 await db.query('update private.platform_roles set enabled=false');
 assert.equal((await request('/api/admin',{cookie:owner.cookie})).status,403);
 for(let n=0;n<10;n++)await auth({action:'sign-in',email:'missing@example.com',password:secret});
 assert.equal((await auth({action:'sign-in',email:'missing@example.com',password:secret})).status,429);
 assert.equal((await auth({action:'recover',email:accounts.member})).status,503);
 assert.equal((await auth({action:'sign-out'},member.cookie)).status,200);
 assert.equal((await request('/api/workspace',{cookie:member.cookie})).status,401);
 console.log('PASS: owner setup and single use, signup/sign-in/sign-out, schema provisioning, database role checks and revocation, account isolation, origin checks, booking concurrency/cancellation, admin controls/audit, password hashing and shared auth throttling.');
} finally {await db.end();}

