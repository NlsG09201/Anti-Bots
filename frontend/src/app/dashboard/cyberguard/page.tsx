"use client";

import { useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Boxes, Fingerprint, Scale, ShieldAlert } from "lucide-react";
import { api } from "@/lib/api";
import { useApiToken } from "@/stores/authStore";

type Asset = {
  id: string;
  name: string;
  asset_type: string;
  identifier: string;
  risk_score: number;
  status: string;
  criticality: string;
};

type Identity = {
  id: string;
  external_identity: string;
  display_name?: string;
  risk_score: number;
  risk_factors: string[];
  investigation_status: string;
};

type CaseRow = {
  id: string;
  title: string;
  status: string;
  severity: string;
  created_at: string;
};

export default function CyberGuardPage() {
  const token = useApiToken();
  const queryClient = useQueryClient();
  const [activeTab, setActiveTab] = useState<"assets" | "identities" | "cases">("assets");
  const [assetName, setAssetName] = useState("");
  const [assetIdentifier, setAssetIdentifier] = useState("");
  const [identityName, setIdentityName] = useState("");
  const [caseTitle, setCaseTitle] = useState("");

  const assetsQuery = useQuery({
    queryKey: ["cyberguard-assets"],
    queryFn: () => api.cyberguard.assets(token),
    enabled: !!token,
  });
  const identitiesQuery = useQuery({
    queryKey: ["cyberguard-identities"],
    queryFn: () => api.cyberguard.identities(token),
    enabled: !!token,
  });
  const casesQuery = useQuery({
    queryKey: ["cyberguard-cases"],
    queryFn: () => api.cyberguard.cases(token),
    enabled: !!token,
  });

  const createAsset = useMutation({
    mutationFn: () =>
      api.cyberguard.createAsset(token, {
        name: assetName,
        asset_type: "application",
        identifier: assetIdentifier,
        risk_score: 0,
        criticality: "medium",
        status: "unknown",
      }),
    onSuccess: () => {
      setAssetName("");
      setAssetIdentifier("");
      queryClient.invalidateQueries({ queryKey: ["cyberguard-assets"] });
    },
  });

  const createIdentity = useMutation({
    mutationFn: () =>
      api.cyberguard.createIdentity(token, {
        external_identity: identityName,
        display_name: identityName,
        risk_score: 0,
        risk_factors: [],
        investigation_status: "open",
      }),
    onSuccess: () => {
      setIdentityName("");
      queryClient.invalidateQueries({ queryKey: ["cyberguard-identities"] });
    },
  });

  const createCase = useMutation({
    mutationFn: () =>
      api.cyberguard.createCase(token, {
        title: caseTitle,
        severity: "medium",
        status: "open",
      }),
    onSuccess: () => {
      setCaseTitle("");
      queryClient.invalidateQueries({ queryKey: ["cyberguard-cases"] });
    },
  });

  const assets = (assetsQuery.data?.assets ?? []) as unknown as Asset[];
  const identities = (identitiesQuery.data?.identities ?? []) as unknown as Identity[];
  const cases = (casesQuery.data?.cases ?? []) as unknown as CaseRow[];

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-bold text-white flex items-center gap-2">
          <ShieldAlert className="text-cyber-accent" />
          CyberGuard Suite
        </h1>
        <p className="mt-1 text-sm text-cyber-muted">
          Activos, identidades e investigaciones forenses con datos persistidos y aislamiento por organización.
        </p>
      </div>

      <div className="flex gap-2">
        {([
          ["assets", "Activos", Boxes],
          ["identities", "Identidades", Fingerprint],
          ["cases", "Casos", Scale],
        ] as const).map(([key, label, Icon]) => (
          <button
            key={key}
            type="button"
            onClick={() => setActiveTab(key)}
            className={`cyber-button-secondary ${activeTab === key ? "border-cyber-accent text-cyber-accent" : ""}`}
          >
            <Icon size={15} /> {label}
          </button>
        ))}
      </div>

      {activeTab === "assets" && (
        <section className="cyber-card p-4 space-y-4">
          <form className="grid gap-3 md:grid-cols-[1fr_1fr_auto]" onSubmit={(event) => { event.preventDefault(); createAsset.mutate(); }}>
            <input className="cyber-input" aria-label="Nombre del activo" placeholder="Nombre del activo" value={assetName} onChange={(event) => setAssetName(event.target.value)} required />
            <input className="cyber-input" aria-label="Identificador" placeholder="Dominio, IP, aplicación o API" value={assetIdentifier} onChange={(event) => setAssetIdentifier(event.target.value)} required />
            <button className="cyber-button-primary" type="submit" disabled={createAsset.isPending}>Registrar activo</button>
          </form>
          {assetsQuery.isError && <p className="text-cyber-danger text-sm">No fue posible consultar los activos.</p>}
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead><tr className="text-cyber-muted border-b border-cyber-border"><th className="py-3 text-left">Activo</th><th>Tipo</th><th>Estado</th><th>Riesgo</th></tr></thead>
              <tbody>{assets.map((asset) => (
                <tr key={asset.id} className="border-b border-cyber-border/50">
                  <td className="py-3 text-white">{asset.name}<div className="text-xs text-cyber-muted">{asset.identifier}</div></td>
                  <td>{asset.asset_type}</td><td>{asset.status}</td><td className="text-cyber-accent">{asset.risk_score}</td>
                </tr>
              ))}</tbody>
            </table>
            {assets.length === 0 && <p className="py-6 text-center text-cyber-muted">Sin activos registrados.</p>}
          </div>
        </section>
      )}

      {activeTab === "identities" && (
        <section className="cyber-card p-4 space-y-4">
          <form className="grid gap-3 md:grid-cols-[1fr_auto]" onSubmit={(event) => { event.preventDefault(); createIdentity.mutate(); }}>
            <input className="cyber-input" aria-label="Identidad" placeholder="Usuario o cuenta autorizada" value={identityName} onChange={(event) => setIdentityName(event.target.value)} required />
            <button className="cyber-button-primary" type="submit" disabled={createIdentity.isPending}>Registrar identidad</button>
          </form>
          {identitiesQuery.isError && <p className="text-cyber-danger text-sm">No fue posible consultar las identidades.</p>}
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead><tr className="text-cyber-muted border-b border-cyber-border"><th className="py-3 text-left">Identidad</th><th>Estado</th><th>Riesgo</th></tr></thead>
              <tbody>{identities.map((identity) => (
                <tr key={identity.id} className="border-b border-cyber-border/50">
                  <td className="py-3 text-white">{identity.display_name || identity.external_identity}</td>
                  <td>{identity.investigation_status}</td><td className="text-cyber-accent">{identity.risk_score}</td>
                </tr>
              ))}</tbody>
            </table>
            {identities.length === 0 && <p className="py-6 text-center text-cyber-muted">Sin identidades registradas.</p>}
          </div>
        </section>
      )}

      {activeTab === "cases" && (
        <section className="cyber-card p-4 space-y-4">
          <form className="grid gap-3 md:grid-cols-[1fr_auto]" onSubmit={(event) => { event.preventDefault(); createCase.mutate(); }}>
            <input className="cyber-input" aria-label="Título del caso" placeholder="Título del caso forense" value={caseTitle} onChange={(event) => setCaseTitle(event.target.value)} required />
            <button className="cyber-button-primary" type="submit" disabled={createCase.isPending}>Abrir caso</button>
          </form>
          {casesQuery.isError && <p className="text-cyber-danger text-sm">No fue posible consultar los casos.</p>}
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead><tr className="text-cyber-muted border-b border-cyber-border"><th className="py-3 text-left">Caso</th><th>Estado</th><th>Severidad</th></tr></thead>
              <tbody>{cases.map((caseRow) => (
                <tr key={caseRow.id} className="border-b border-cyber-border/50">
                  <td className="py-3 text-white">{caseRow.title}</td><td>{caseRow.status}</td><td>{caseRow.severity}</td>
                </tr>
              ))}</tbody>
            </table>
            {cases.length === 0 && <p className="py-6 text-center text-cyber-muted">Sin casos forenses registrados.</p>}
          </div>
        </section>
      )}
    </div>
  );
}
