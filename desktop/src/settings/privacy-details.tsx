import { useState } from 'react';
import { Button } from '../components/ui/button';

export function PrivacyDetails({ ready }: { ready: boolean }) {
  const [privacy, setPrivacy] = useState(false);
  return <>
    <Button variant={ready ? 'outline' : 'ghost'} className={ready ? 'settings-privacy' : 'row-disclosure onboarding-privacy'} onClick={() => setPrivacy(!privacy)} aria-expanded={privacy} aria-controls="privacy-details">Privacy details</Button>
    {privacy && <section className="privacy-details" id="privacy-details" aria-labelledby="privacy-heading"><h2 id="privacy-heading">Privacy and local storage</h2><p>OpenUsage has no hosted account or telemetry. Account connections require your approval. Provider credentials stay with Codex.</p><p>Encrypted storage protects application records. It does not encrypt provider credential files or operating-system swap.</p><p>Codex handles approved sign-in requests, connection checks, and readings. Monitoring runs only while OpenUsage is open and your workspace is unlocked.</p><p>OpenUsage reads token counts from the local logs of {ready ? 'enabled tools' : 'the tools you choose'} and never saves prompts, responses, or code. Its bundled ccusage reader (MIT License, github.com/ryoppippi/ccusage, modified with OpenUsage patches at github.com/Debrato2005/OpenUsage/tree/main/patches/ccusage) runs with your user rights and is not sandboxed.</p></section>}
  </>;
}
