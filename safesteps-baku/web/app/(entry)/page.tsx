import App from "@/App";
import { Entry } from "@/ui/Entry";
/** The bare address sends people to their language. In the sandboxed preview it is the whole app. */
export default function Page() { return process.env.NEXT_PUBLIC_EMBED === "1" ? <App lang="en" view="home" /> : <Entry />; }
