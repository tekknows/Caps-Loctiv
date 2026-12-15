globalThis.LOCTIV_LEGAL_COPY = Object.freeze({
  privacy: {
    title: "LOCTIV Privacy Policy",
    html: `
      <p class="legal-draft">Draft for review. The legal operator, applicable jurisdictions, effective date, and live retention settings must be confirmed by LOCTIV and reviewed by qualified privacy counsel before production publication.</p>
      <p><strong>Operator and contact.</strong> LOCTIV is operated by the organization that provides your account and manages your assigned device. The organization's registered legal name has not been supplied for this draft. For privacy questions or requests, contact <a href="mailto:admin@loctiv.com">admin@loctiv.com</a> or your employer's LOCTIV administrator.</p>
      <h2>Information LOCTIV processes</h2>
      <ul>
        <li><strong>Account information:</strong> work email, profile details, account status, role, permissions, and authentication/session information.</li>
        <li><strong>Device information:</strong> device and assignment identifiers, asset/model/serial details when provided, registration and approval status, operating-system and browser details, and extension version.</li>
        <li><strong>Work and website activity:</strong> work-session and attendance events, device heartbeat/status, and monitored website-domain events. The reviewed employee-extension code submits matched domains for blocked attempts, with an event time and blocked status; it does not submit page contents or full URL paths through that event.</li>
        <li><strong>Support information:</strong> ticket subjects, descriptions, replies, affected application details, and supported image or PDF attachments.</li>
        <li><strong>Administration and security records:</strong> administrator actions, audit events, device-registration events, and information needed to protect accounts and validate assigned devices.</li>
      </ul>
      <h2>Why information is used</h2>
      <p>LOCTIV processes this information to authenticate authorized users, verify assigned devices, apply employer-defined schedules and website controls, support work-session and device operations, provide analytics to authorized staff, handle support requests, maintain audit records, and protect the service.</p>
      <h2>Website monitoring</h2>
      <p>When enabled by the organization, the employee extension checks browser activity against configured website policies. The reviewed code records a configured matching domain when a blocked attempt occurs. It does not collect keystrokes, page text, form contents, or complete URL paths through this event. Monitoring settings and the live deployment's exact event behavior should be verified before use.</p>
      <h2>Storage and service providers</h2>
      <p>LOCTIV uses Supabase for authentication, database, and private attachment storage, and Vercel for static application hosting when deployed there. The extension stores operational session, device-verification, policy-cache, and settings data, including a theme selected by the user, in Chrome extension storage. The admin website uses session/local browser storage for authentication and application operation. Optional browser storage can remember a theme, sidebar layout, email, or persistent sign-in when accepted; you can reject or change this preference in the application. The reviewed LOCTIV code does not set cookies or use advertising or third-party analytics trackers. Confirm this description if integrations are added.</p>
      <h2>Sharing and access</h2>
      <p>Information is available to the employer's authorized administrators and IT staff according to configured permissions. Supabase and Vercel process data as service providers for hosting and application operations. The reviewed application contains no advertising or data-broker workflow; the operator must confirm its full sharing practices before publication. The employer may have additional employment, security, or records-management obligations.</p>
      <h2>Retention and deletion</h2>
      <p>Retention depends on the employer's settings and the production database configuration. Repository migrations provide configurable cleanup for selected categories, including resolved tickets, ended device assignments, resolved device-registration requests, and audit records. Those migrations do not establish which settings are active in a live project, and other data may be retained under the employer's policy. Ask your administrator for the applicable schedule or to submit a correction/deletion request.</p>
      <h2>Security</h2>
      <p>The application is designed to use authenticated access, device verification, server-side privileged operations, and Supabase row-level security. These controls are effective only when the required migrations and production configuration are correctly applied. The production operator must verify live access policies and deployment settings. Never send passwords or authentication tokens to support.</p>
      <h2>Your choices and rights</h2>
      <p>Depending on applicable law, you may have rights to access, correct, delete, restrict, or object to certain processing. Contact your employer or <a href="mailto:admin@loctiv.com">admin@loctiv.com</a>. Because the employer controls employee accounts and records, some requests may need to be handled by the employer and may be limited by legal or operational requirements.</p>
      <h2>Policy updates</h2>
      <p>The operator should update this policy when its data practices change and provide notice as required. Applicable jurisdiction, legal operator, effective date, production retention settings, and privacy contact must be finalized before this draft is used as the production policy.</p>`
  },
  terms: {
    title: "LOCTIV Terms and Conditions",
    html: `
      <p class="legal-draft">Draft for review. The legal operator, governing law, effective date, and deployment-specific terms must be confirmed by LOCTIV and reviewed by qualified counsel before production publication.</p>
      <p>These terms apply to access to LOCTIV as provided by an employer or organization. Use of LOCTIV may also be governed by workplace policies, employment agreements, and local law. If these terms conflict with mandatory law or an applicable agreement, that law or agreement controls.</p>
      <h2>Authorized use</h2>
      <p>Employees may use the LOCTIV extension only with their authorized account and an assigned, approved device. Administrators and IT staff may use the dashboard only within their assigned roles and permissions. Keep credentials private, use approved devices, and promptly report suspected account or device compromise.</p>
      <h2>Device and account responsibilities</h2>
      <p>Users must provide accurate account and device-registration information, protect assigned devices, and not bypass or interfere with LOCTIV's verification, schedules, monitoring, or security controls. Administrators must assign access and devices in accordance with organizational policy.</p>
      <h2>Monitoring and blocking</h2>
      <p>The organization may configure LOCTIV to monitor matched website domains, record work-session/device events, and block access to specified sites during defined schedules. These controls are administered by the organization and must be communicated and used in compliance with applicable law and workplace policy. See the <a href="privacy.html">Privacy Policy</a> for the reviewed data categories.</p>
      <h2>Prohibited activity</h2>
      <ul>
        <li>Attempting to access another person's account, records, or device without authorization.</li>
        <li>Disabling, bypassing, reverse engineering, or disrupting security or monitoring controls, except where applicable law expressly permits.</li>
        <li>Using LOCTIV to violate law, workplace policy, privacy rights, or another person's rights.</li>
        <li>Submitting malicious files, unlawful content, or information you are not authorized to share.</li>
      </ul>
      <h2>Availability and limitations</h2>
      <p>LOCTIV depends on browser, network, hosting, and Supabase services and may be unavailable, delayed, or changed. The service is provided for organizational administration and does not guarantee uninterrupted operation, complete blocking, or error-free analytics. Do not rely on LOCTIV as the only security or attendance control.</p>
      <h2>Suspension and changes</h2>
      <p>The organization may suspend or terminate access when an account or device is no longer authorized, or when required for security or policy reasons. LOCTIV's operator may update the service and these terms; material changes should be communicated as required by law.</p>
      <h2>Contact</h2>
      <p>For access or support questions, contact your organization's administrator or <a href="mailto:admin@loctiv.com">admin@loctiv.com</a>. Governing law, registered operator, effective date, and any customer-facing service terms remain to be confirmed.</p>`
  }
});
