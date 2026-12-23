/**
 * Events that cross module borders. Declared here, in one place, so both sides agree before either exists.
 * Emit them from the owning module only (named in the comment). Module-private events are declared inside the module.
 */
import type { Agreement, AgreementEvent } from './agreements';
import type { Bill } from './bills';
import type { Cents, Id, Ms } from './common';
import type { Company, Employee } from './company';
import type { Holding } from './holdings';
import type { Hazard, Machine, MachineStatus } from './compute';
import type { HubRepo } from './hub';
import type { LegalCase } from './law';
import type { Endpoint, ModelArtifact, TrainJob } from './ml';
import type { Visit } from './outside';
import type { SimArticle } from './press';
import type { LabModel, OpenLicense } from './race';
import type { SiteChange, SitePage } from './sites';
import type { XPost } from './social';
import type { DeliveredOrder } from './system';
import type { Deployment, DomainRecord, HostingProject } from './web';
import type { WorkItem } from './workforce';

declare module '@/kernel/bus' {
  interface WorldEvents {
    /* compute */
    'machine.status': { machine: Machine; previous: MachineStatus | null; reason?: string };
    'hazard.started': Hazard;
    'hazard.ended': Hazard;
    /* ml */
    'job.status': { job: TrainJob };
    'artifact.created': ModelArtifact;
    'endpoint.status': { endpoint: Endpoint; previous: Endpoint['status'] | null };
    /** Settled every few minutes of world time while an endpoint has traffic. */
    'endpoint.settled': { endpoint: Endpoint; from: Ms; to: Ms; requests: number; revenueCents: Cents };
    /* web */
    'domain.registered': DomainRecord;
    'site.deployed': { project: HostingProject; deployment: Deployment };
    /** Simulated people who signed up or tried to buy on the player's site. */
    'site.signups': { project: HostingProject; count: number; at: Ms };
    /* huggingface */
    'hub.repo': { repo: HubRepo; event: 'created' | 'uploaded' | 'deleted' };
    /* x: something the PLAYER published */
    'x.posted': XPost;
    /* billing */
    'billing.ready': { accountId: Id };
    'billing.collected': { amountCents: Cents; payments: number; description: string; ref: string; at: Ms };
    /* company */
    'company.changed': {
      company: Company;
      event: 'filed' | 'incorporated' | 'updated' | 'bankruptcy' | 'dissolved';
      /** As it was before, for whoever shows its name or logo and has to change with it. */
      previous?: Company;
    };
    'employee.joined': Employee;
    'employee.left': { employee: Employee; reason: 'resigned' | 'fired'; note?: string };
    'work.done': WorkItem;
    /* shopping */
    'order.delivered': DeliveredOrder;
    /* ai labs */
    'race.release': LabModel;
    /** A model of this world never existed after all: its page, its repository and its entries go with it. */
    'race.unsaid': LabModel;
    /** The weights of a model that was closed are given away. */
    'race.opened': { model: LabModel; license: OpenLicense; gated: boolean; text: string };
    /* press */
    'press.published': SimArticle;
    /* contracts (src/world/agreements.ts) */
    'agreement.changed': { agreement: Agreement; event: AgreementEvent; obligationId?: Id };
    /* outside: the player went somewhere, or did not show up. `summary` says in one or two sentences what came of it. */
    'visit.ended': { visit: Visit; summary: string };
    /* websites of organisations (src/world/sites.ts); neither field when something was taken down */
    'site.changed': { host: string; change?: SiteChange; page?: SitePage };
    /* shares and companies the player owns (src/world/holdings.ts) */
    'holding.changed': { holding: Holding; previousShare: number };
    /* local */
    'bill.changed': { bill: Bill };
    /* law */
    'case.changed': { case: LegalCase; event: 'opened' | 'moved' | 'closed' };
  }
}

export {};
