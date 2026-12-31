import Link from "next/link";

export default function NotFound() {
  return (
    <div className="grid min-h-[50dvh] content-center justify-items-center gap-3 p-4 text-center">
      <h1>Not found</h1>
      <Link href="/" className="btn">Go to Overview</Link>
    </div>
  );
}
