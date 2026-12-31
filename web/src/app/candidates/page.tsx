"use client";
import { Suspense } from "react";
import { CandidateBrowser } from "@/components/candidate/CandidateBrowser";
import { useApp } from "@/components/shell/AppContext";
import { PageHeader } from "@/components/shell/PageHeader";
import { Button } from "@/components/ui/Button";
import { Loading } from "@/components/ui/States";

export default function CandidatesPage() {
  const { openUpload } = useApp();
  return (
    <>
      <PageHeader title="Candidates" description="Everyone across your openings.">
        <Button variant="primary" onClick={() => openUpload()}>Upload resumes</Button>
      </PageHeader>
      <Suspense fallback={<Loading />}>
        <CandidateBrowser onUpload={() => openUpload()} />
      </Suspense>
    </>
  );
}
