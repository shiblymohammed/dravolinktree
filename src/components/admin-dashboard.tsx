"use client";
import { useEffect, useRef, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { ArrowUpRight, BookOpen, Check, ChevronDown, ChevronUp, CircleCheck, Eye, FileText, Image as ImageIcon, Layers, LayoutGrid, LoaderCircle, LogOut, Pencil, Plus, Search, Settings2, Trash2, UploadCloud, X } from "lucide-react";
import { Brand } from "./brand";
import { type Brochure, type CarouselImage, type Collection, type Database, type Settings } from "@/lib/types";
import { formatSize } from "@/lib/format";
import { shrinkImage } from "@/lib/shrink-image";
import { MAX_IMAGE_SIZE, MAX_PDF_SIZE } from "@/lib/validation";

export function AdminDashboard({ initialData }: { initialData: Database }) {
  const router = useRouter();
  const [tab, setTab] = useState<"brochures" | "collections" | "settings" | "carousel">("brochures");
  const [brochures, setBrochures] = useState(initialData.brochures.slice().sort((a, b) => b.createdAt.localeCompare(a.createdAt)));
  const [collections, setCollections] = useState<Collection[]>((initialData.collections || []).slice().sort((a, b) => a.order - b.order));
  const [settings, setSettings] = useState(initialData.settings);
  const [carouselImages, setCarouselImages] = useState<CarouselImage[]>((initialData.carouselImages || []).slice().sort((a, b) => a.order - b.order));
  const [query, setQuery] = useState("");
  const [filter, setFilter] = useState("All brochures");
  const [modalOpen, setModalOpen] = useState(false);
  const [editing, setEditing] = useState<Brochure | null>(null);
  const [file, setFile] = useState<File | null>(null);
  const [dragging, setDragging] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [pendingDelete, setPendingDelete] = useState<Brochure | null>(null);
  const [deleteError, setDeleteError] = useState("");
  const [pageError, setPageError] = useState("");

  // Brochure cover state
  const [coverFile, setCoverFile] = useState<File | null>(null);
  const [coverPreviewUrl, setCoverPreviewUrl] = useState<string | null>(null);
  const [coverRemoved, setCoverRemoved] = useState(false);
  const [coverPreparing, setCoverPreparing] = useState(false);

  // Collection management state
  const [collectionModalOpen, setCollectionModalOpen] = useState(false);
  const [editingCollection, setEditingCollection] = useState<Collection | null>(null);
  const [collectionName, setCollectionName] = useState("");
  const [collectionFile, setCollectionFile] = useState<File | null>(null);
  const [collectionPreviewUrl, setCollectionPreviewUrl] = useState<string | null>(null);
  const [collectionDragging, setCollectionDragging] = useState(false);
  const [collectionBusy, setCollectionBusy] = useState(false);
  const [collectionError, setCollectionError] = useState("");
  const [pendingCollectionDelete, setPendingCollectionDelete] = useState<Collection | null>(null);
  const [collectionDeleteError, setCollectionDeleteError] = useState("");

  // Carousel management state
  const [carouselFile, setCarouselFile] = useState<File | null>(null);
  const [carouselAlt, setCarouselAlt] = useState("");
  const [carouselBusy, setCarouselBusy] = useState(false);
  const [carouselError, setCarouselError] = useState("");
  const [carouselDragging, setCarouselDragging] = useState(false);
  const [pendingCarouselDelete, setPendingCarouselDelete] = useState<CarouselImage | null>(null);

  const editDialog = useRef<HTMLDialogElement>(null);
  const deleteDialog = useRef<HTMLDialogElement>(null);
  const collectionEditDialog = useRef<HTMLDialogElement>(null);
  const collectionDeleteDialog = useRef<HTMLDialogElement>(null);
  const carouselDeleteDialog = useRef<HTMLDialogElement>(null);
  const uploadInput = useRef<HTMLInputElement>(null);
  const collectionInput = useRef<HTMLInputElement>(null);
  const coverInput = useRef<HTMLInputElement>(null);
  const coverRequest = useRef(0);
  const carouselInput = useRef<HTMLInputElement>(null);
  const refreshTimeout = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => { if (modalOpen) editDialog.current?.showModal(); else editDialog.current?.close(); }, [modalOpen]);
  useEffect(() => { if (pendingDelete) deleteDialog.current?.showModal(); else deleteDialog.current?.close(); }, [pendingDelete]);
  useEffect(() => { if (collectionModalOpen) collectionEditDialog.current?.showModal(); else collectionEditDialog.current?.close(); }, [collectionModalOpen]);
  useEffect(() => { if (pendingCollectionDelete) collectionDeleteDialog.current?.showModal(); else collectionDeleteDialog.current?.close(); }, [pendingCollectionDelete]);
  useEffect(() => { if (pendingCarouselDelete) carouselDeleteDialog.current?.showModal(); else carouselDeleteDialog.current?.close(); }, [pendingCarouselDelete]);
  useEffect(() => { if (!notice) return; const timer = setTimeout(() => setNotice(""), 5000); return () => clearTimeout(timer); }, [notice]);
  const collectionPreviewRef = useRef<string | null>(null);
  function updateCollectionPreview(nextFile: File | null) {
    if (collectionPreviewRef.current) {
      URL.revokeObjectURL(collectionPreviewRef.current);
      collectionPreviewRef.current = null;
    }
    if (nextFile) {
      const objectUrl = URL.createObjectURL(nextFile);
      collectionPreviewRef.current = objectUrl;
      setCollectionPreviewUrl(objectUrl);
    } else {
      setCollectionPreviewUrl(null);
    }
  }
  useEffect(() => {
    return () => {
      if (collectionPreviewRef.current) URL.revokeObjectURL(collectionPreviewRef.current);
    };
  }, []);

  useEffect(() => () => { if (coverPreviewUrl) URL.revokeObjectURL(coverPreviewUrl); }, [coverPreviewUrl]);

  const published = brochures.filter(item => item.published).length;
  const shown = brochures.filter(item => `${item.title} ${item.category}`.toLowerCase().includes(query.toLowerCase()) && (filter === "All brochures" || item.published === (filter === "Published")));

  const coverShown = coverPreviewUrl || (!coverRemoved && editing?.coverFilename ? `/images/covers/${editing.coverFilename}` : null);
  const brochureCategoryOptions = (() => {
    const names = collections.map(c => c.name);
    if (editing && editing.category && !names.includes(editing.category)) {
      return [editing.category, ...names];
    }
    return names;
  })();

  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  async function request<T = any>(url: string, options: RequestInit): Promise<T> {
    const response = await fetch(url, options);
    const text = await response.text();
    let result: Record<string, unknown> = {};
    if (text) {
      try {
        result = JSON.parse(text);
      } catch {
        // Non-JSON response (e.g. proxy 413/504 plain text)
      }
    }
    if (response.status === 401) { router.replace("/admin/login"); throw new Error("Your session expired. Please sign in again."); }
    if (!response.ok) {
      if (response.status === 413) throw new Error("This file is too large for the server to accept.");
      const msg = typeof result.error === "string" && result.error ? result.error : `Something went wrong (HTTP ${response.status}).`;
      throw new Error(msg);
    }
    return result as T;
  }

  function openEditor(item: Brochure | null = null) { setEditing(item); setFile(null); resetCover(); setError(""); setModalOpen(true); }

  function resetCover() {
    coverRequest.current += 1;
    setCoverFile(null); setCoverPreviewUrl(null); setCoverRemoved(false); setCoverPreparing(false);
  }

  async function chooseCover(chosen?: File) {
    if (!chosen) return;
    setError("");
    const current = ++coverRequest.current;
    setCoverPreparing(true);
    try {
      const ready = await shrinkImage(chosen);
      if (current !== coverRequest.current) return;
      setCoverFile(ready); setCoverPreviewUrl(URL.createObjectURL(ready)); setCoverRemoved(false);
    } catch (error) {
      if (current === coverRequest.current) setError((error as Error).message);
    } finally { if (current === coverRequest.current) setCoverPreparing(false); }
  }

  async function saveCover(brochure: Brochure): Promise<Brochure> {
    const url = `/api/brochures/${brochure.id}/cover`;
    if (coverFile) {
      const data = new FormData();
      data.set("file", coverFile);
      return (await request<{ brochure: Brochure }>(url, { method: "POST", body: data })).brochure;
    }
    if (coverRemoved && brochure.coverFilename) return (await request<{ brochure: Brochure }>(url, { method: "DELETE" })).brochure;
    return brochure;
  }

  function openCollectionEditor(item: Collection | null = null) {
    setEditingCollection(item);
    setCollectionName(item?.name || "");
    setCollectionFile(null);
    updateCollectionPreview(null);
    setCollectionError("");
    setCollectionModalOpen(true);
  }

  function chooseFile(chosen?: File) {
    setError("");
    if (!chosen) return;
    if (!chosen.name.toLowerCase().endsWith(".pdf")) { setError("Please select a PDF file."); return; }
    if (chosen.size > MAX_PDF_SIZE) { setError("The maximum PDF size is 20 MB."); return; }
    setFile(chosen);
  }

  function chooseCollectionFile(chosen?: File) {
    setCollectionError("");
    if (!chosen) return;
    const ext = chosen.name.split(".").pop()?.toLowerCase();
    if (!ext || !["jpg", "jpeg", "png", "webp"].includes(ext)) { setCollectionError("Only JPG, PNG, and WebP images are allowed."); return; }
    if (chosen.size > MAX_IMAGE_SIZE) { setCollectionError("Image must be 4 MB or smaller."); return; }
    setCollectionFile(chosen);
    updateCollectionPreview(chosen);
  }

  function chooseCarouselFile(chosen?: File) {
    setCarouselError("");
    if (!chosen) return;
    const ext = chosen.name.split(".").pop()?.toLowerCase();
    if (!ext || !["jpg", "jpeg", "png", "webp"].includes(ext)) { setCarouselError("Only JPG, PNG, and WebP images are allowed."); return; }
    if (chosen.size > MAX_IMAGE_SIZE) { setCarouselError("Image must be 4 MB or smaller."); return; }
    setCarouselFile(chosen);
  }

  async function saveBrochure(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault(); setError("");
    if (!editing && !file) { setError("Choose a PDF before uploading."); return; }
    if (!brochureCategoryOptions.length) { setError("Please create at least one collection before uploading a brochure."); return; }
    setBusy(true);
    const data = new FormData(event.currentTarget);
    const payload = {
      title: String(data.get("title") ?? ""),
      description: String(data.get("description") ?? ""),
      category: String(data.get("category") ?? ""),
      published: data.get("published") === "on",
    };
    try {
      let result: { brochure: Brochure };
      if (editing) {
        result = (await request(`/api/brochures/${editing.id}`, {
          method: "PATCH",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(payload),
        })) as { brochure: Brochure };
        setBrochures(items => items.map(item => item.id === editing.id ? result.brochure : item));
      } else {
        const chosenFile = file!;
        const ticket = (await request("/api/brochures/upload-url", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ filename: chosenFile.name, size: chosenFile.size }),
        })) as { mode: "direct"; id: string; filename: string; uploadUrl: string } | { mode: "proxy" };

        let uploadedDirectly = false;
        if (ticket.mode === "direct") {
          let putOk = false;
          let putStatus = 0;
          try {
            const putResponse = await fetch(ticket.uploadUrl, {
              method: "PUT",
              headers: { "Content-Type": "application/pdf" },
              body: chosenFile,
            });
            putOk = putResponse.ok;
            putStatus = putResponse.status;
          } catch {
            putOk = false;
          }

          if (putOk) {
            uploadedDirectly = true;
            result = (await request("/api/brochures", {
              method: "POST",
              headers: { "Content-Type": "application/json" },
              body: JSON.stringify({
                ...payload,
                id: ticket.id,
                filename: ticket.filename,
                originalName: chosenFile.name,
              }),
            })) as { brochure: Brochure };
          } else if (chosenFile.size > 4 * 1024 * 1024) {
            throw new Error(putStatus
              ? `Cloudflare R2 rejected the upload (HTTP ${putStatus}). Check the R2 access keys and their write permission.`
              : "The upload to Cloudflare R2 could not be completed. Check your connection and that the bucket's CORS policy allows PUT requests from this site.");
          }
        }

        if (!uploadedDirectly) {
          data.set("file", chosenFile);
          data.set("published", String(payload.published));
          result = (await request("/api/brochures", { method: "POST", body: data })) as { brochure: Brochure };
        }
        setBrochures(items => [result!.brochure, ...items]);
      }
      const saved = result!.brochure;
      try {
        const withCover = await saveCover(saved);
        setBrochures(items => items.map(item => item.id === withCover.id ? withCover : item));
      } catch (error) {
        // The brochure itself is saved: keep the editor open on it so only the cover is retried.
        setEditing(saved); setFile(null);
        throw new Error(`The brochure was saved, but its cover was not: ${(error as Error).message}`);
      }
      setModalOpen(false); setNotice(editing ? "Brochure updated." : "Your brochure has been uploaded."); router.refresh();
    } catch (error) { setError((error as Error).message); } finally { setBusy(false); }
  }

  async function deleteBrochure() {
    if (!pendingDelete) return;
    setBusy(true); setDeleteError("");
    try { await request(`/api/brochures/${pendingDelete.id}`, { method: "DELETE" }); setBrochures(items => items.filter(item => item.id !== pendingDelete.id)); setPendingDelete(null); setNotice("Brochure deleted."); router.refresh(); }
    catch (error) { setDeleteError((error as Error).message); } finally { setBusy(false); }
  }

  async function saveCollection(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setCollectionError("");
    const trimmed = collectionName.trim();
    if (!trimmed) { setCollectionError("Enter a collection name."); return; }
    if (!editingCollection && !collectionFile) { setCollectionError("Choose a cover image for this collection."); return; }
    setCollectionBusy(true);
    const data = new FormData();
    data.set("name", trimmed);
    if (collectionFile) data.set("file", collectionFile);
    try {
      if (editingCollection) {
        const result: { collection: Collection; renamedFrom?: string } = await request(`/api/collections/${editingCollection.id}`, { method: "PATCH", body: data });
        setCollections(items => items.map(item => item.id === editingCollection.id ? result.collection : item));
        if (result.renamedFrom) {
          setBrochures(items => items.map(b => b.category === result.renamedFrom ? { ...b, category: result.collection.name } : b));
        }
        setNotice("Collection updated.");
      } else {
        const result: { collection: Collection } = await request("/api/collections", { method: "POST", body: data });
        setCollections(items => [...items, result.collection].sort((a, b) => a.order - b.order));
        setNotice("Collection added.");
      }
      setCollectionModalOpen(false);
      router.refresh();
    } catch (error) {
      setCollectionError((error as Error).message);
    } finally {
      setCollectionBusy(false);
    }
  }

  async function deleteCollectionItem() {
    if (!pendingCollectionDelete) return;
    setCollectionBusy(true); setCollectionDeleteError("");
    try {
      await request(`/api/collections/${pendingCollectionDelete.id}`, { method: "DELETE" });
      setCollections(items => items.filter(item => item.id !== pendingCollectionDelete.id));
      setPendingCollectionDelete(null);
      setNotice("Collection deleted.");
      router.refresh();
    } catch (error) {
      setCollectionDeleteError((error as Error).message);
    } finally {
      setCollectionBusy(false);
    }
  }

  async function moveCollection(collection: Collection, direction: "up" | "down") {
    const currentIndex = collections.findIndex(c => c.id === collection.id);
    if (currentIndex === -1) return;
    if (direction === "up" && currentIndex === 0) return;
    if (direction === "down" && currentIndex === collections.length - 1) return;
    const swapIndex = direction === "up" ? currentIndex - 1 : currentIndex + 1;
    const swapItem = collections[swapIndex];
    setCollectionBusy(true); setPageError("");
    try {
      await request(`/api/collections/${collection.id}`, { method: "PATCH", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ order: swapItem.order }) });
      await request(`/api/collections/${swapItem.id}`, { method: "PATCH", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ order: collection.order }) });
      const updated = [...collections];
      updated[currentIndex] = { ...collection, order: swapItem.order };
      updated[swapIndex] = { ...swapItem, order: collection.order };
      setCollections(updated.sort((a, b) => a.order - b.order));
      if (refreshTimeout.current) clearTimeout(refreshTimeout.current);
      refreshTimeout.current = setTimeout(() => router.refresh(), 1000);
    } catch (error) {
      setPageError((error as Error).message);
    } finally {
      setCollectionBusy(false);
    }
  }

  async function uploadCarouselImage() {
    if (!carouselFile) { setCarouselError("Choose an image before uploading."); return; }
    if (!carouselAlt.trim()) { setCarouselError("Alt text is required."); return; }
    setCarouselBusy(true); setCarouselError("");
    const data = new FormData();
    data.set("file", carouselFile);
    data.set("alt", carouselAlt);
    try {
      const result = await request("/api/carousel", { method: "POST", body: data });
      setCarouselImages(items => [...items, result.carouselImage].sort((a, b) => a.order - b.order));
      setCarouselFile(null); setCarouselAlt(""); setNotice("Carousel image uploaded."); router.refresh();
    } catch (error) { setCarouselError((error as Error).message); } finally { setCarouselBusy(false); }
  }

  async function deleteCarouselImage() {
    if (!pendingCarouselDelete) return;
    setCarouselBusy(true); setCarouselError("");
    try {
      await request(`/api/carousel/${pendingCarouselDelete.id}`, { method: "DELETE" });
      setCarouselImages(items => items.filter(item => item.id !== pendingCarouselDelete.id));
      setPendingCarouselDelete(null); setNotice("Carousel image deleted."); router.refresh();
    } catch (error) { setCarouselError((error as Error).message); } finally { setCarouselBusy(false); }
  }

  async function moveCarouselImage(image: CarouselImage, direction: "up" | "down") {
    const currentIndex = carouselImages.findIndex(img => img.id === image.id);
    if (currentIndex === -1) return;
    if (direction === "up" && currentIndex === 0) return;
    if (direction === "down" && currentIndex === carouselImages.length - 1) return;
    const swapIndex = direction === "up" ? currentIndex - 1 : currentIndex + 1;
    const swapImage = carouselImages[swapIndex];
    setCarouselBusy(true); setCarouselError("");
    try {
      await request(`/api/carousel/${image.id}`, { method: "PATCH", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ order: swapImage.order }) });
      await request(`/api/carousel/${swapImage.id}`, { method: "PATCH", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ order: image.order }) });
      const updated = [...carouselImages];
      updated[currentIndex] = { ...image, order: swapImage.order };
      updated[swapIndex] = { ...swapImage, order: image.order };
      setCarouselImages(updated.sort((a, b) => a.order - b.order));
      if (refreshTimeout.current) clearTimeout(refreshTimeout.current);
      refreshTimeout.current = setTimeout(() => router.refresh(), 1000);
    } catch (error) { setCarouselError((error as Error).message); } finally { setCarouselBusy(false); }
  }

  async function saveSettings(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault(); setBusy(true); setPageError("");
    const form = Object.fromEntries(new FormData(event.currentTarget)) as Settings;
    try { const result = await request("/api/settings", { method: "PUT", headers: { "Content-Type": "application/json" }, body: JSON.stringify(form) }); setSettings(result.settings); setNotice("Your contact details are now live."); router.refresh(); }
    catch (error) { setPageError((error as Error).message); } finally { setBusy(false); }
  }

  async function logout() {
    setBusy(true); setPageError("");
    try { await request("/api/auth/logout", { method: "POST" }); router.replace("/admin/login"); router.refresh(); }
    catch (error) { setPageError((error as Error).message); setBusy(false); }
  }

  const breadcrumbLabel = tab === "brochures" ? "Brochure library" : tab === "collections" ? "Collections" : tab === "carousel" ? "Carousel images" : "Contact & links";
  const pageEyebrow = tab === "brochures" ? "A LITTLE BEHIND THE BEAUTIFUL" : tab === "collections" ? "CURATE YOUR CATEGORIES" : tab === "carousel" ? "SHOWCASE YOUR BEST" : "KEEP THE CONVERSATION GOING";
  const pageTitle = tab === "brochures" ? "Your brochure library." : tab === "collections" ? "Collections & categories." : tab === "carousel" ? "Carousel images." : "Keep the conversation going.";
  const pageSubtitle = tab === "brochures" ? "Curate, share, and keep your collections looking their best." : tab === "collections" ? "Add, rename, or remove collections and set a cover image for each category." : tab === "carousel" ? "Upload images for the homepage carousel. They auto-advance every 5 seconds." : "One home for every way your customers can reach you.";

  const pendingDeleteBrochureCount = pendingCollectionDelete
    ? brochures.filter(b => b.category === pendingCollectionDelete.name).length
    : 0;

  return (
    <div className="admin-shell">
      <aside className="admin-sidebar">
        <Brand light />
        <span className="sidebar-label">THE ADMIN STUDIO</span>
        <nav aria-label="Admin navigation">
          <button className={tab === "brochures" ? "selected" : ""} onClick={() => { setTab("brochures"); setPageError(""); }}>
            <BookOpen size={18} /> Brochure library<span>{brochures.length}</span>
          </button>
          <button className={tab === "collections" ? "selected" : ""} onClick={() => { setTab("collections"); setPageError(""); }}>
            <Layers size={18} /> Collections<span>{collections.length}</span>
          </button>
          <button className={tab === "carousel" ? "selected" : ""} onClick={() => { setTab("carousel"); setPageError(""); }}>
            <ImageIcon size={18} /> Carousel images<span>{carouselImages.length}</span>
          </button>
          <button className={tab === "settings" ? "selected" : ""} onClick={() => { setTab("settings"); setPageError(""); }}>
            <Settings2 size={18} /> Contact &amp; links
          </button>
        </nav>
        <div className="sidebar-bottom">
          <p>Beautiful things,<br /><em>thoughtfully managed.</em></p>
          <Link href="/" target="_blank">Visit the website <ArrowUpRight size={15} /></Link>
          <button disabled={busy} onClick={logout}><LogOut size={16} /> Sign out</button>
        </div>
      </aside>

      <div className="admin-workspace">
        <header className="admin-header">
          <span><LayoutGrid size={15} /> DravoHome / <strong>{breadcrumbLabel}</strong></span>
          <span className="admin-profile"><span>D</span>DravoHome team</span>
        </header>

        <main className="admin-main">
          <div className="admin-page-heading">
            <div>
              <span className="eyebrow">{pageEyebrow}</span>
              <h1>{pageTitle}</h1>
              <p>{pageSubtitle}</p>
            </div>
            {tab === "brochures" && <button className="solid-button" onClick={() => openEditor()}><Plus size={18} /> Upload brochure</button>}
            {tab === "collections" && <button className="solid-button" onClick={() => openCollectionEditor()}><Plus size={18} /> Add collection</button>}
          </div>

          {pageError && <p role="alert" className="error-message">{pageError}</p>}

          {tab === "brochures" ? (
            <>
              <div className="admin-stats">
                <div><span className="stat-icon"><BookOpen size={20} /></span><div><span>Total brochures</span><strong>{brochures.length.toString().padStart(2, "0")}</strong></div><span className="stat-note">YOUR COLLECTION</span></div>
                <div><span className="stat-icon green"><CircleCheck size={20} /></span><div><span>Published</span><strong>{published.toString().padStart(2, "0")}</strong></div><span className="stat-note">LIVE ON YOUR WEBSITE</span></div>
                <div><span className="stat-icon"><FileText size={20} /></span><div><span>Drafts</span><strong>{(brochures.length - published).toString().padStart(2, "0")}</strong></div><span className="stat-note">WAITING IN THE WINGS</span></div>
              </div>
              <section className="admin-library">
                <div className="admin-library-top">
                  <div className="admin-filter-tabs">
                    {["All brochures", "Published", "Drafts"].map(item => (
                      <button className={filter === item ? "active" : ""} aria-pressed={filter === item} key={item} onClick={() => setFilter(item)}>{item}</button>
                    ))}
                  </div>
                  <label className="search-field">
                    <Search size={16} />
                    <span className="sr-only">Search your library</span>
                    <input placeholder="Search your library" value={query} onChange={event => setQuery(event.target.value)} />
                  </label>
                </div>
                {shown.length ? (
                  <div className="table-scroll">
                    <table className="brochure-table">
                      <thead><tr><th>Brochure</th><th>Collection</th><th>Status</th><th>Added</th><th><span className="sr-only">Actions</span></th></tr></thead>
                      <tbody>
                        {shown.map(item => (
                          <tr key={item.id}>
                            <td><div className="table-file">{item.coverFilename ? <img src={`/images/covers/${item.coverFilename}`} alt="" className="collection-thumb" /> : <span><FileText size={23} strokeWidth={1.3} /></span>}<div><strong>{item.title}</strong><small>PDF · {formatSize(item.size)}</small></div></div></td>
                            <td>{item.category}</td>
                            <td><span className={`status-badge ${item.published ? "published" : "draft"}`}><span />{item.published ? "Published" : "Draft"}</span></td>
                            <td>{new Date(item.createdAt).toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "numeric", timeZone: "Asia/Kolkata" })}</td>
                            <td>
                              <div className="table-actions">
                                <a className="icon-button" href={`/api/brochures/${item.id}`} aria-label={`Preview ${item.title}`} target="_blank" rel="noopener noreferrer"><Eye size={16} /></a>
                                <button className="icon-button" onClick={() => openEditor(item)} aria-label={`Edit ${item.title}`}><Pencil size={15} /></button>
                                <button className="icon-button delete-action" onClick={() => { setPendingDelete(item); setDeleteError(""); }} aria-label={`Delete ${item.title}`}><Trash2 size={15} /></button>
                              </div>
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                ) : (
                  <div className="admin-empty">
                    <span className="empty-icon"><UploadCloud size={35} strokeWidth={1.1} /></span>
                    <h2>{brochures.length ? "Nothing in this corner yet." : "Your first collection starts here."}</h2>
                    <p>{brochures.length ? "Try a different search or filter to find your brochure." : "Upload a brochure and give your customers a closer look at beautiful living."}</p>
                    {!brochures.length && <button className="solid-button" onClick={() => openEditor()}><Plus size={16} /> Upload your first brochure</button>}
                  </div>
                )}
                <div className="admin-table-footer"><span>{shown.length} {shown.length === 1 ? "brochure" : "brochures"}</span><span>PDF files · Up to 20 MB each</span></div>
              </section>
              <div className="admin-tip"><span className="tip-icon"><Check size={16} /></span><p>Published brochures appear in your <Link href="/brochures" target="_blank">public collection <ArrowUpRight size={12} /></Link>. Drafts are visible only to your team.</p></div>
            </>
          ) : tab === "collections" ? (
            <>
              <section className="admin-library">
                {collections.length ? (
                  <div className="table-scroll">
                    <table className="brochure-table">
                      <thead><tr><th>Collection</th><th>Brochures</th><th>Added</th><th><span className="sr-only">Actions</span></th></tr></thead>
                      <tbody>
                        {collections.map((collection, index) => {
                          const count = brochures.filter(b => b.category === collection.name).length;
                          const imgSrc = collection.imageFilename ? `/images/collections/${collection.imageFilename}` : "/images/hero.png";
                          return (
                            <tr key={collection.id}>
                              <td>
                                <div className="table-file">
                                  <img src={imgSrc} alt={collection.name} className="collection-thumb" />
                                  <div>
                                    <strong>{collection.name}</strong>
                                    <small>{collection.imageFilename ? "Custom cover image" : "Default cover image"}</small>
                                  </div>
                                </div>
                              </td>
                              <td>{count} {count === 1 ? "brochure" : "brochures"}</td>
                              <td>{new Date(collection.createdAt).toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "numeric", timeZone: "Asia/Kolkata" })}</td>
                              <td>
                                <div className="table-actions">
                                  <button className="icon-button" disabled={index === 0 || collectionBusy} onClick={() => moveCollection(collection, "up")} aria-label={`Move ${collection.name} up`}><ChevronUp size={16} /></button>
                                  <button className="icon-button" disabled={index === collections.length - 1 || collectionBusy} onClick={() => moveCollection(collection, "down")} aria-label={`Move ${collection.name} down`}><ChevronDown size={16} /></button>
                                  <button className="icon-button" disabled={collectionBusy} onClick={() => openCollectionEditor(collection)} aria-label={`Edit ${collection.name}`}><Pencil size={15} /></button>
                                  <button className="icon-button delete-action" disabled={collectionBusy} onClick={() => { setPendingCollectionDelete(collection); setCollectionDeleteError(""); }} aria-label={`Delete ${collection.name}`}><Trash2 size={15} /></button>
                                </div>
                              </td>
                            </tr>
                          );
                        })}
                      </tbody>
                    </table>
                  </div>
                ) : (
                  <div className="admin-empty">
                    <span className="empty-icon"><Layers size={35} strokeWidth={1.1} /></span>
                    <h2>No collections yet.</h2>
                    <p>Add your first collection with a cover image to organize your brochures and showcase categories.</p>
                    <button className="solid-button" onClick={() => openCollectionEditor()}><Plus size={16} /> Add your first collection</button>
                  </div>
                )}
                <div className="admin-table-footer"><span>{collections.length} {collections.length === 1 ? "collection" : "collections"}</span><span>JPG, PNG, WebP · Up to 4 MB each</span></div>
              </section>
              <div className="admin-tip"><span className="tip-icon"><Check size={16} /></span><p>Collection images appear as brochure covers in your <Link href="/brochures" target="_blank">public brochure library <ArrowUpRight size={12} /></Link>. Renaming a collection automatically updates its brochures.</p></div>
            </>
          ) : tab === "carousel" ? (
            <>
              <section className="admin-library">
                <div style={{ padding: "28px 32px", borderBottom: "1px solid var(--line)" }}>
                  <h2 style={{ fontFamily: "Georgia, serif", fontSize: "23px", fontWeight: 400, margin: "0 0 20px" }}>Upload a new image</h2>
                  <input ref={carouselInput} type="file" accept="image/*" className="sr-only" tabIndex={-1} onChange={event => chooseCarouselFile(event.target.files?.[0])} />
                  <button className={`drop-zone ${carouselDragging ? "dragging" : ""} ${carouselFile ? "has-file" : ""}`} type="button" onClick={() => carouselInput.current?.click()} onDragOver={event => { event.preventDefault(); setCarouselDragging(true); }} onDragLeave={() => setCarouselDragging(false)} onDrop={event => { event.preventDefault(); setCarouselDragging(false); chooseCarouselFile(event.dataTransfer.files[0]); }} style={{ marginBottom: "20px" }}>
                    <UploadCloud size={30} strokeWidth={1.2} />
                    <strong>{carouselFile ? carouselFile.name : "Drop your image here"}</strong>
                    <span>{carouselFile ? `${formatSize(carouselFile.size)} · Click to choose another image` : "or click to choose a file · JPG, PNG, WebP up to 4 MB"}</span>
                  </button>
                  <label style={{ display: "flex", flexDirection: "column", gap: "9px", fontSize: "11px", color: "#6a6155", marginBottom: "20px" }}>
                    Alt text (required)
                    <input value={carouselAlt} onChange={e => setCarouselAlt(e.target.value)} placeholder="Describe the image for accessibility" maxLength={200} style={{ background: "#ffffff3d", border: "1px solid var(--line)", padding: "13px 14px", width: "100%", fontSize: "12px", color: "var(--ink)" }} />
                  </label>
                  {carouselError && <p role="alert" className="error-message" style={{ marginBottom: "20px" }}>{carouselError}</p>}
                  <button className="solid-button" disabled={carouselBusy || !carouselFile || !carouselAlt.trim()} onClick={uploadCarouselImage}>
                    {carouselBusy ? "Uploading…" : "Upload image"}{carouselBusy ? <LoaderCircle size={16} className="spin" /> : <Plus size={16} />}
                  </button>
                </div>
                {carouselImages.length ? (
                  <div className="table-scroll">
                    <table className="brochure-table">
                      <thead><tr><th>Image</th><th>Alt text</th><th>Order</th><th>Uploaded</th><th><span className="sr-only">Actions</span></th></tr></thead>
                      <tbody>
                        {carouselImages.map((image, index) => (
                          <tr key={image.id}>
                            <td><img src={`/images/carousel/${image.filename}`} alt={image.alt} style={{ width: "40px", height: "40px", objectFit: "cover" }} /></td>
                            <td style={{ maxWidth: "300px" }}>{image.alt}</td>
                            <td>{image.order}</td>
                            <td>{new Date(image.createdAt).toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "numeric", timeZone: "Asia/Kolkata" })}</td>
                            <td>
                              <div className="table-actions">
                                <button className="icon-button" disabled={index === 0 || carouselBusy} onClick={() => moveCarouselImage(image, "up")} aria-label="Move up"><ChevronUp size={16} /></button>
                                <button className="icon-button" disabled={index === carouselImages.length - 1 || carouselBusy} onClick={() => moveCarouselImage(image, "down")} aria-label="Move down"><ChevronDown size={16} /></button>
                                <button className="icon-button delete-action" disabled={carouselBusy} onClick={() => setPendingCarouselDelete(image)} aria-label={`Delete ${image.alt}`}><Trash2 size={15} /></button>
                              </div>
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                ) : (
                  <div className="admin-empty">
                    <span className="empty-icon"><ImageIcon size={35} strokeWidth={1.1} /></span>
                    <h2>No carousel images yet.</h2>
                    <p>Upload your first image to get started. Images will auto-advance on the homepage.</p>
                  </div>
                )}
                <div className="admin-table-footer"><span>{carouselImages.length} {carouselImages.length === 1 ? "image" : "images"}</span><span>JPG, PNG, WebP · Up to 4 MB each</span></div>
              </section>
            </>
          ) : (
            <form className="settings-form" onSubmit={saveSettings}>
              <div className="settings-intro"><span className="stat-icon"><Settings2 size={22} /></span><div><h2>Every connection, considered.</h2><p>Leave a field blank to show a friendly &quot;coming soon&quot; message.</p></div></div>
              <div className="settings-grid">
                <label>Instagram URL<input type="url" name="instagram" defaultValue={settings.instagram} placeholder="https://www.instagram.com/yourprofile" maxLength={500} /><small>Use your full Instagram profile link.</small></label>
                <label>Facebook URL<input type="url" name="facebook" defaultValue={settings.facebook} placeholder="https://www.facebook.com/yourpage" maxLength={500} /><small>Use your full Facebook page link.</small></label>
                <label>WhatsApp number<input name="whatsapp" type="tel" defaultValue={settings.whatsapp} placeholder="+91 98765 43210" maxLength={24} /><small>Include the country code.</small></label>
                <label>Phone number<input name="phone" type="tel" defaultValue={settings.phone} placeholder="+91 98765 43210" maxLength={24} /><small>The call button will dial this number.</small></label>
                <label className="full-width">Experience centre address<textarea name="address" defaultValue={settings.address} placeholder="Your showroom address" rows={3} maxLength={300} /></label>
                <label className="full-width">Opening hours<input name="hours" defaultValue={settings.hours} placeholder="e.g. Monday–Saturday, 10 am–8 pm" maxLength={150} /></label>
              </div>
              <div className="settings-save"><span>Changes appear on your homepage immediately.</span><button className="solid-button" disabled={busy} type="submit">{busy ? "Saving…" : "Save changes"}{busy ? <LoaderCircle size={16} className="spin" /> : <Check size={16} />}</button></div>
            </form>
          )}

          <div className="admin-copyright">© {new Date().getFullYear()} DravoHome. The art of living well.</div>
        </main>
      </div>

      <div className={`toast ${notice ? "visible" : ""}`} role="status" aria-live="polite">
        {notice && <><CircleCheck size={18} />{notice}<button aria-label="Dismiss notification" onClick={() => setNotice("")}><X size={15} /></button></>}
      </div>

      <dialog className="editor-dialog" ref={editDialog} onCancel={event => { if (busy) event.preventDefault(); else setModalOpen(false); }} onClick={event => { if (event.target === event.currentTarget && !busy) setModalOpen(false); }}>
        {modalOpen && (
          <>
            <div className="dialog-header">
              <div><span className="eyebrow">CURATE YOUR COLLECTION</span><h2>{editing ? "A little refinement." : "Something beautiful to share."}</h2></div>
              <button disabled={busy} className="icon-button" aria-label="Close editor" onClick={() => setModalOpen(false)}><X size={20} /></button>
            </div>
            <form key={editing?.id || "new"} onSubmit={saveBrochure}>
              {!editing && (
                <>
                  <input ref={uploadInput} type="file" accept="application/pdf,.pdf" className="sr-only" tabIndex={-1} onChange={event => chooseFile(event.target.files?.[0])} />
                  <button className={`drop-zone ${dragging ? "dragging" : ""} ${file ? "has-file" : ""}`} type="button" onClick={() => uploadInput.current?.click()} onDragOver={event => { event.preventDefault(); setDragging(true); }} onDragLeave={() => setDragging(false)} onDrop={event => { event.preventDefault(); setDragging(false); chooseFile(event.dataTransfer.files[0]); }}>
                    <UploadCloud size={30} strokeWidth={1.2} />
                    <strong>{file ? file.name : "Drop your brochure here"}</strong>
                    <span>{file ? `${formatSize(file.size)} · Click to choose another PDF` : "or click to choose a file · PDF up to 20 MB"}</span>
                  </button>
                </>
              )}
              <div className="collection-preview-wrap cover-field">
                <input ref={coverInput} type="file" aria-label="Cover image file" accept="image/jpeg,image/png,image/webp" className="sr-only" tabIndex={-1} onChange={event => { chooseCover(event.target.files?.[0]); event.target.value = ""; }} />
                {coverShown ? <img src={coverShown} alt="Cover preview" className="collection-preview-img" /> : <span className="collection-preview-img cover-placeholder"><ImageIcon size={22} strokeWidth={1.3} /></span>}
                <div className="collection-preview-meta">
                  <strong>Cover image <em>(optional)</em></strong>
                  <span>{coverPreparing ? "Preparing image…" : coverFile ? "Ready to save" : coverShown ? "Shown on your brochures page" : "Without one, the collection image is shown."}</span>
                  <div className="cover-buttons">
                    <button type="button" className="text-button" disabled={busy || coverPreparing} onClick={() => coverInput.current?.click()}>{coverShown ? "Change cover" : "Choose cover"}</button>
                    {coverShown && <button type="button" className="text-button" disabled={busy || coverPreparing} onClick={() => { resetCover(); setCoverRemoved(true); }}>Remove cover</button>}
                  </div>
                </div>
              </div>
              <label>Brochure title<input name="title" required maxLength={100} defaultValue={editing?.title} placeholder="e.g. The Living Collection" /></label>
              <label>
                Collection
                <select name="category" defaultValue={editing?.category || brochureCategoryOptions[0] || ""} disabled={!brochureCategoryOptions.length}>
                  {brochureCategoryOptions.length ? (
                    brochureCategoryOptions.map(item => <option key={item} value={item}>{item}</option>)
                  ) : (
                    <option value="">No collections available</option>
                  )}
                </select>
              </label>
              <label>A few words about the collection<textarea name="description" maxLength={350} rows={3} defaultValue={editing?.description} placeholder="A little introduction to what's inside…" /></label>
              <label className="checkbox-label"><input name="published" type="checkbox" defaultChecked={editing?.published ?? true} /><span><strong>Publish to your website</strong><small>Uncheck to save privately as a draft.</small></span></label>
              {error && <p role="alert" className="error-message">{error}</p>}
              <div className="dialog-footer">
                <button className="outline-button" type="button" disabled={busy} onClick={() => setModalOpen(false)}>Cancel</button>
                <button className="solid-button" type="submit" disabled={busy || coverPreparing || !brochureCategoryOptions.length}>{busy ? "Saving…" : editing ? "Save changes" : "Upload brochure"}{busy ? <LoaderCircle size={16} className="spin" /> : <ArrowUpRight size={16} />}</button>
              </div>
            </form>
          </>
        )}
      </dialog>

      <dialog className="editor-dialog" ref={collectionEditDialog} onCancel={event => { if (collectionBusy) event.preventDefault(); else setCollectionModalOpen(false); }} onClick={event => { if (event.target === event.currentTarget && !collectionBusy) setCollectionModalOpen(false); }}>
        {collectionModalOpen && (
          <>
            <div className="dialog-header">
              <div><span className="eyebrow">CURATE YOUR CATEGORIES</span><h2>{editingCollection ? "Refine collection." : "Add a new collection."}</h2></div>
              <button disabled={collectionBusy} className="icon-button" aria-label="Close collection editor" onClick={() => setCollectionModalOpen(false)}><X size={20} /></button>
            </div>
            <form key={editingCollection?.id || "new-collection"} onSubmit={saveCollection}>
              <label>
                Collection name
                <input
                  name="name"
                  required
                  maxLength={60}
                  value={collectionName}
                  onChange={e => setCollectionName(e.target.value)}
                  placeholder="e.g. Living, Dining, Bedroom"
                />
              </label>

              {(collectionPreviewUrl || editingCollection) && (
                <div className="collection-preview-wrap">
                  <img
                    src={collectionPreviewUrl || (editingCollection?.imageFilename ? `/images/collections/${editingCollection.imageFilename}` : "/images/hero.png")}
                    alt={collectionName || "Collection cover preview"}
                    className="collection-preview-img"
                  />
                  <div className="collection-preview-meta">
                    <strong>{collectionFile ? collectionFile.name : editingCollection?.imageFilename ? "Current cover image" : "Default cover image"}</strong>
                    <span>{collectionFile ? `${formatSize(collectionFile.size)} · Ready to upload` : "Upload a new image below to replace it"}</span>
                  </div>
                </div>
              )}

              <div>
                <input ref={collectionInput} type="file" accept="image/jpeg,image/png,image/webp,.jpg,.jpeg,.png,.webp" className="sr-only" tabIndex={-1} onChange={event => chooseCollectionFile(event.target.files?.[0])} />
                <button
                  className={`drop-zone ${collectionDragging ? "dragging" : ""} ${collectionFile ? "has-file" : ""}`}
                  type="button"
                  style={{ width: "100%" }}
                  onClick={() => collectionInput.current?.click()}
                  onDragOver={event => { event.preventDefault(); setCollectionDragging(true); }}
                  onDragLeave={() => setCollectionDragging(false)}
                  onDrop={event => { event.preventDefault(); setCollectionDragging(false); chooseCollectionFile(event.dataTransfer.files[0]); }}
                >
                  <UploadCloud size={28} strokeWidth={1.2} />
                  <strong>{collectionFile ? collectionFile.name : editingCollection ? "Drop a new image to replace cover" : "Drop your collection image here"}</strong>
                  <span>{collectionFile ? `${formatSize(collectionFile.size)} · Click to choose another image` : "or click to choose a file · JPG, PNG, WebP up to 4 MB (min 200×200px)"}</span>
                </button>
              </div>

              {collectionError && <p role="alert" className="error-message">{collectionError}</p>}

              <div className="dialog-footer">
                <button className="outline-button" type="button" disabled={collectionBusy} onClick={() => setCollectionModalOpen(false)}>Cancel</button>
                <button className="solid-button" type="submit" disabled={collectionBusy}>
                  {collectionBusy ? "Saving…" : editingCollection ? "Save changes" : "Add collection"}
                  {collectionBusy ? <LoaderCircle size={16} className="spin" /> : <ArrowUpRight size={16} />}
                </button>
              </div>
            </form>
          </>
        )}
      </dialog>

      <dialog className="delete-dialog" ref={deleteDialog} onCancel={event => { if (busy) event.preventDefault(); else setPendingDelete(null); }}>
        <span className="delete-dialog-icon"><Trash2 size={24} /></span>
        <h2>Remove this brochure?</h2>
        <p>&quot;{pendingDelete?.title}&quot; will be removed from your library and website. You can upload it again later.</p>
        {deleteError && <p className="error-message" role="alert">{deleteError}</p>}
        <div className="dialog-footer">
          <button className="outline-button" disabled={busy} onClick={() => setPendingDelete(null)}>Keep brochure</button>
          <button className="danger-button" disabled={busy} onClick={deleteBrochure}>{busy ? "Deleting…" : "Delete brochure"}</button>
        </div>
      </dialog>

      <dialog className="delete-dialog" ref={collectionDeleteDialog} onCancel={event => { if (collectionBusy) event.preventDefault(); else setPendingCollectionDelete(null); }}>
        <span className="delete-dialog-icon"><Trash2 size={24} /></span>
        <h2>Remove this collection?</h2>
        <p>
          &quot;{pendingCollectionDelete?.name}&quot; and its cover image will be removed from your collections list.
          {pendingDeleteBrochureCount > 0 ? ` ${pendingDeleteBrochureCount} ${pendingDeleteBrochureCount === 1 ? "brochure is" : "brochures are"} currently assigned to this collection and will remain accessible under All collections.` : ""}
        </p>
        {collectionDeleteError && <p className="error-message" role="alert">{collectionDeleteError}</p>}
        <div className="dialog-footer">
          <button className="outline-button" disabled={collectionBusy} onClick={() => setPendingCollectionDelete(null)}>Keep collection</button>
          <button className="danger-button" disabled={collectionBusy} onClick={deleteCollectionItem}>{collectionBusy ? "Deleting…" : "Delete collection"}</button>
        </div>
      </dialog>

      <dialog className="delete-dialog" ref={carouselDeleteDialog} onCancel={event => { if (carouselBusy) event.preventDefault(); else setPendingCarouselDelete(null); }}>
        <span className="delete-dialog-icon"><Trash2 size={24} /></span>
        <h2>Remove this image?</h2>
        <p>This carousel image will be removed from your homepage. You can upload it again later.</p>
        {carouselError && <p className="error-message" role="alert">{carouselError}</p>}
        <div className="dialog-footer">
          <button className="outline-button" disabled={carouselBusy} onClick={() => setPendingCarouselDelete(null)}>Keep image</button>
          <button className="danger-button" disabled={carouselBusy} onClick={deleteCarouselImage}>{carouselBusy ? "Deleting…" : "Delete image"}</button>
        </div>
      </dialog>
    </div>
  );
}
