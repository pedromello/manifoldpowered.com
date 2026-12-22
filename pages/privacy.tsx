import LegalPage from "components/legal/LegalPage";
import { privacy } from "lib/legal/privacy";

export default function PrivacyPage() {
  return <LegalPage kind="privacy" copy={privacy} />;
}
