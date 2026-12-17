import LegalPage from "components/legal/LegalPage";
import { terms } from "lib/legal/terms";

export default function TermsPage() {
  return <LegalPage kind="terms" copy={terms} />;
}
