import { LandingPage } from "@/components/app/landing/landing-page";

// The front page: what TheInvite is, for organisers. There is no list of events
// here on purpose: an event's invitation pages are reached by the address its
// organiser shares (/e/<address>), and a draft must stay private until it is published.
export default function Home() {
  return <LandingPage />;
}
