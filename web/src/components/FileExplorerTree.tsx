"use client";

import React from "react";
import {
  ChevronDown,
  ChevronRight,
  ChevronsDownUp,
  Download,
  FileCode2,
  FilePlus2,
  FileText,
  FlaskConical,
  Folder,
  FolderOpen,
  FolderPlus,
  Pencil,
  Plus,
  RotateCcw,
  Settings2,
  Trash2,
} from "lucide-react";
import type { WorkspaceFile } from "@/lib/templates";

interface FolderNode {
  kind: "folder";
  name: string;
  path: string;
  children: TreeNode[];
}

interface FileNode {
  kind: "file";
  name: string;
  path: string;
  file: WorkspaceFile;
}

type TreeNode = FolderNode | FileNode;

interface FileExplorerTreeProps {
  files: WorkspaceFile[];
  customFolders: string[];
  activeFileId: string;
  onSelectFile: (id: string) => void;
  onCreateFile: (folderPath: string, fileName: string) => void;
  onCreateFolder: (folderPath: string) => void;
  onRenameFile: (id: string, newName: string) => void;
  onDeleteFile: (id: string) => void;
  onDeleteFolder: (folderPath: string) => void;
  onDownloadActiveFile: () => void;
  onResetWorkspace: () => void;
  onRunInspect: (pathOverride?: string) => Promise<void>;
}

function buildWorkspaceTree(files: WorkspaceFile[], customFolders: string[]): TreeNode[] {
  const rootMap = new Map<string, FolderNode>();

  const ensureFolder = (folderPath: string): FolderNode | null => {
    const clean = folderPath.replace(/^\/+|\/+$/g, "");
    if (!clean) return null;
    if (rootMap.has(clean)) return rootMap.get(clean)!;

    const parts = clean.split("/").filter(Boolean);
    let currentPath = "";
    let parentNode: FolderNode | null = null;

    for (const seg of parts) {
      currentPath = currentPath ? `${currentPath}/${seg}` : seg;
      let node = rootMap.get(currentPath);
      if (!node) {
        node = { kind: "folder", name: seg, path: currentPath, children: [] };
        rootMap.set(currentPath, node);
        if (parentNode) {
          parentNode.children.push(node);
        }
      }
      parentNode = node;
    }
    return parentNode;
  };

  for (const dir of customFolders) {
    ensureFolder(dir);
  }

  const rootNodes: TreeNode[] = [];
  const topSeen = new Set<string>();

  for (const dirNode of rootMap.values()) {
    if (!dirNode.path.includes("/") && !topSeen.has(dirNode.path)) {
      topSeen.add(dirNode.path);
      rootNodes.push(dirNode);
    }
  }

  for (const file of files) {
    const cleanFolder = (file.folder || "").replace(/^\/+|\/+$/g, "");
    const leaf: FileNode = {
      kind: "file",
      name: file.name,
      path: cleanFolder ? `${cleanFolder}/${file.name}` : file.name,
      file,
    };

    if (!cleanFolder) {
      rootNodes.push(leaf);
    } else {
      const parent = ensureFolder(cleanFolder);
      if (parent) {
        if (!parent.path.includes("/") && !topSeen.has(parent.path)) {
          topSeen.add(parent.path);
          rootNodes.push(parent);
        }
        // Check first segment at root in case ensureFolder created ancestors
        const topSeg = cleanFolder.split("/")[0];
        const topNode = rootMap.get(topSeg);
        if (topNode && !topSeen.has(topSeg)) {
          topSeen.add(topSeg);
          rootNodes.push(topNode);
        }
        parent.children.push(leaf);
      }
    }
  }

  const sortNodes = (nodes: TreeNode[]): TreeNode[] => {
    nodes.sort((a, b) => {
      if (a.kind !== b.kind) return a.kind === "folder" ? -1 : 1;
      return a.name.localeCompare(b.name);
    });
    for (const node of nodes) {
      if (node.kind === "folder") {
        sortNodes(node.children);
      }
    }
    return nodes;
  };

  return sortNodes(rootNodes);
}

function renderFileIcon(name: string) {
  if (name.endsWith(".toml")) {
    return <Settings2 className="w-3.5 h-3.5 text-amber-400 shrink-0" />;
  }
  if (name.endsWith("_test.gno")) {
    return <FlaskConical className="w-3.5 h-3.5 text-emerald-400 shrink-0" />;
  }
  if (name.endsWith(".md")) {
    return <FileText className="w-3.5 h-3.5 text-violet-400 shrink-0" />;
  }
  return <FileCode2 className="w-3.5 h-3.5 text-cyan-400 shrink-0" />;
}

export default function FileExplorerTree({
  files,
  customFolders,
  activeFileId,
  onSelectFile,
  onCreateFile,
  onCreateFolder,
  onRenameFile,
  onDeleteFile,
  onDeleteFolder,
  onDownloadActiveFile,
  onResetWorkspace,
  onRunInspect,
}: FileExplorerTreeProps) {
  const [workspaceOpen, setWorkspaceOpen] = React.useState(true);
  const [expandedFolders, setExpandedFolders] = React.useState<Record<string, boolean>>({
    realms: true,
    "realms/realmforge": true,
    "realms/escrow": true,
    "realms/voting": true,
    tokens: true,
    tests: true,
  });

  // Inline creation & rename state
  const [createMode, setCreateMode] = React.useState<{
    type: "file" | "folder";
    parentPath: string;
  } | null>(null);
  const [createValue, setCreateValue] = React.useState("");
  const [renamingId, setRenamingId] = React.useState<string | null>(null);
  const [renameValue, setRenameValue] = React.useState("");
  const [showCreateMenu, setShowCreateMenu] = React.useState(false);
  const [showPresets, setShowPresets] = React.useState(true);

  const tree = React.useMemo(
    () => buildWorkspaceTree(files, customFolders),
    [files, customFolders]
  );

  const toggleFolder = (folderPath: string) => {
    setExpandedFolders((prev) => ({ ...prev, [folderPath]: !prev[folderPath] }));
  };

  const openCreator = (type: "file" | "folder", parentPath: string) => {
    setWorkspaceOpen(true);
    if (parentPath) {
      setExpandedFolders((prev) => ({ ...prev, [parentPath]: true }));
    }
    setCreateMode({ type, parentPath });
    setCreateValue("");
    setShowCreateMenu(false);
  };

  const commitCreate = (e: React.FormEvent) => {
    e.preventDefault();
    const raw = createValue.trim().replace(/^\/+|\/+$/g, "");
    if (!raw || !createMode) {
      setCreateMode(null);
      return;
    }

    if (createMode.type === "folder") {
      const target = createMode.parentPath ? `${createMode.parentPath}/${raw}` : raw;
      onCreateFolder(target);
      setExpandedFolders((prev) => ({ ...prev, [target]: true }));
    } else {
      // Allow typed path like "sub/my_contract.gno"
      const parts = raw.split("/").filter(Boolean);
      const fileName = parts.pop() || raw;
      const subDir = parts.join("/");
      const targetFolder = [createMode.parentPath, subDir].filter(Boolean).join("/");
      if (targetFolder) {
        setExpandedFolders((prev) => ({ ...prev, [targetFolder]: true }));
      }
      onCreateFile(targetFolder, fileName);
    }

    setCreateMode(null);
    setCreateValue("");
  };

  const commitRename = (e: React.FormEvent, id: string) => {
    e.preventDefault();
    const trimmed = renameValue.trim();
    if (trimmed) {
      onRenameFile(id, trimmed);
    }
    setRenamingId(null);
  };

  const collapseAll = () => {
    setExpandedFolders({});
  };

  const renderInlineCreator = (depth: number) => {
    if (!createMode) return null;
    return (
      <form
        onSubmit={commitCreate}
        style={{ paddingLeft: `${depth * 14 + 10}px` }}
        className="flex items-center gap-1.5 py-1 pr-2"
      >
        {createMode.type === "folder" ? (
          <FolderPlus className="w-3.5 h-3.5 text-amber-400 shrink-0" />
        ) : (
          <FilePlus2 className="w-3.5 h-3.5 text-cyan-400 shrink-0" />
        )}
        <input
          value={createValue}
          onChange={(e) => setCreateValue(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === "Escape") setCreateMode(null);
          }}
          onBlur={() => {
            if (!createValue.trim()) setCreateMode(null);
          }}
          placeholder={createMode.type === "folder" ? "folder_name" : "contract.gno"}
          autoFocus
          className="flex-1 min-w-0 bg-[#0B0F17] border border-cyan-500/70 rounded px-1.5 py-0.5 text-[11.5px] font-mono text-white outline-none"
        />
      </form>
    );
  };

  const renderNodes = (nodes: TreeNode[], depth: number): React.ReactNode => {
    return nodes.map((node) => {
      if (node.kind === "folder") {
        const isOpen = Boolean(expandedFolders[node.path]);
        return (
          <div key={`dir-${node.path}`}>
            <div
              onClick={() => toggleFolder(node.path)}
              style={{ paddingLeft: `${depth * 14 + 6}px` }}
              className="group flex items-center justify-between pr-1.5 py-1 rounded-md hover:bg-slate-800/60 text-slate-300 cursor-pointer select-none transition"
            >
              <div className="flex items-center gap-1.5 min-w-0">
                {isOpen ? (
                  <ChevronDown className="w-3.5 h-3.5 text-slate-500 shrink-0" />
                ) : (
                  <ChevronRight className="w-3.5 h-3.5 text-slate-500 shrink-0" />
                )}
                {isOpen ? (
                  <FolderOpen className="w-3.5 h-3.5 text-amber-400/90 shrink-0" />
                ) : (
                  <Folder className="w-3.5 h-3.5 text-amber-400/80 shrink-0" />
                )}
                <span className="text-[12px] font-medium truncate">{node.name}</span>
              </div>

              <div className="hidden group-hover:flex items-center gap-0.5 shrink-0">
                <button
                  type="button"
                  onClick={(e) => {
                    e.stopPropagation();
                    openCreator("file", node.path);
                  }}
                  title={`New file inside ${node.path}`}
                  className="p-0.5 rounded hover:bg-slate-700 text-slate-400 hover:text-cyan-300 cursor-pointer"
                >
                  <FilePlus2 className="w-3 h-3" />
                </button>
                <button
                  type="button"
                  onClick={(e) => {
                    e.stopPropagation();
                    openCreator("folder", node.path);
                  }}
                  title={`New subfolder inside ${node.path}`}
                  className="p-0.5 rounded hover:bg-slate-700 text-slate-400 hover:text-amber-300 cursor-pointer"
                >
                  <FolderPlus className="w-3 h-3" />
                </button>
                <button
                  type="button"
                  onClick={(e) => {
                    e.stopPropagation();
                    onDeleteFolder(node.path);
                  }}
                  title={`Delete folder ${node.name}`}
                  className="p-0.5 rounded hover:bg-slate-700 text-slate-400 hover:text-rose-400 cursor-pointer"
                >
                  <Trash2 className="w-3 h-3" />
                </button>
              </div>
            </div>

            {isOpen && (
              <div className="relative">
                <div
                  style={{ left: `${depth * 14 + 13}px` }}
                  className="absolute top-0 bottom-0 w-px bg-slate-800/80 pointer-events-none"
                />
                {createMode?.parentPath === node.path && renderInlineCreator(depth + 1)}
                {node.children.length > 0 ? (
                  renderNodes(node.children, depth + 1)
                ) : createMode?.parentPath !== node.path ? (
                  <div
                    style={{ paddingLeft: `${(depth + 1) * 14 + 10}px` }}
                    className="py-1 text-[10.5px] italic text-slate-600 select-none"
                  >
                    empty folder
                  </div>
                ) : null}
              </div>
            )}
          </div>
        );
      }

      const active = node.file.id === activeFileId;
      const isRenaming = renamingId === node.file.id;

      return (
        <div
          key={node.file.id}
          onClick={() => {
            if (!isRenaming) onSelectFile(node.file.id);
          }}
          style={{ paddingLeft: `${depth * 14 + 12}px` }}
          className={`group flex items-center justify-between pr-1.5 py-1 rounded-md text-[12px] cursor-pointer transition ${
            active
              ? "bg-cyan-500/15 text-cyan-200 border-l-2 border-cyan-400 font-medium"
              : "text-slate-300 hover:bg-slate-800/55 border-l-2 border-transparent"
          }`}
        >
          <div className="flex items-center gap-1.5 min-w-0 flex-1">
            {renderFileIcon(node.name)}
            {isRenaming ? (
              <form
                onSubmit={(e) => commitRename(e, node.file.id)}
                onClick={(e) => e.stopPropagation()}
                className="flex-1 min-w-0"
              >
                <input
                  value={renameValue}
                  onChange={(e) => setRenameValue(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === "Escape") setRenamingId(null);
                  }}
                  onBlur={() => setRenamingId(null)}
                  autoFocus
                  className="w-full bg-[#0B0F17] border border-cyan-500 rounded px-1 py-0 text-[11.5px] font-mono text-white outline-none"
                />
              </form>
            ) : (
              <span className="truncate font-mono text-[11.5px]">{node.name}</span>
            )}
          </div>

          {!isRenaming && (
            <div className="hidden group-hover:flex items-center gap-0.5 shrink-0">
              <button
                type="button"
                onClick={(e) => {
                  e.stopPropagation();
                  setRenamingId(node.file.id);
                  setRenameValue(node.file.name);
                }}
                title="Rename file"
                className="p-0.5 rounded hover:bg-slate-700 text-slate-400 hover:text-white cursor-pointer"
              >
                <Pencil className="w-3 h-3" />
              </button>
              {files.length > 1 && (
                <button
                  type="button"
                  onClick={(e) => {
                    e.stopPropagation();
                    onDeleteFile(node.file.id);
                  }}
                  title="Delete file"
                  className="p-0.5 rounded hover:bg-slate-700 text-slate-400 hover:text-rose-400 cursor-pointer"
                >
                  <Trash2 className="w-3 h-3" />
                </button>
              )}
            </div>
          )}
        </div>
      );
    });
  };

  return (
    <div className="flex flex-col h-full">
      {/* Remix-style Explorer Header */}
      <div className="h-10 px-3.5 border-b border-slate-800/80 flex items-center justify-between shrink-0">
        <span className="text-[11px] font-bold uppercase tracking-wider text-slate-300">
          File Explorer
        </span>
        <div className="flex items-center gap-1">
          <button
            type="button"
            onClick={() => openCreator("file", "")}
            title="New File"
            className="p-1 rounded hover:bg-slate-800 text-slate-400 hover:text-cyan-300 cursor-pointer"
          >
            <FilePlus2 className="w-3.5 h-3.5" />
          </button>
          <button
            type="button"
            onClick={() => openCreator("folder", "")}
            title="New Folder"
            className="p-1 rounded hover:bg-slate-800 text-slate-400 hover:text-amber-300 cursor-pointer"
          >
            <FolderPlus className="w-3.5 h-3.5" />
          </button>
          <button
            type="button"
            onClick={collapseAll}
            title="Collapse Folders"
            className="p-1 rounded hover:bg-slate-800 text-slate-400 hover:text-white cursor-pointer"
          >
            <ChevronsDownUp className="w-3.5 h-3.5" />
          </button>
          <button
            type="button"
            onClick={onDownloadActiveFile}
            title="Download active file"
            className="p-1 rounded hover:bg-slate-800 text-slate-400 hover:text-white cursor-pointer"
          >
            <Download className="w-3.5 h-3.5" />
          </button>
          <button
            type="button"
            onClick={onResetWorkspace}
            title="Reset default RealmForge workspace"
            className="p-1 rounded hover:bg-slate-800 text-slate-400 hover:text-rose-300 cursor-pointer"
          >
            <RotateCcw className="w-3.5 h-3.5" />
          </button>
        </div>
      </div>

      {/* Prominent Remix-Style + Create Button */}
      <div className="p-2.5 border-b border-slate-800/70 relative shrink-0">
        <button
          type="button"
          onClick={() => setShowCreateMenu((p) => !p)}
          className="w-full py-1.5 px-3 rounded-lg bg-gradient-to-r from-sky-500 to-cyan-500 hover:from-sky-400 hover:to-cyan-400 text-slate-950 font-bold text-xs flex items-center justify-center gap-1.5 shadow-sm shadow-cyan-500/20 cursor-pointer transition"
        >
          <Plus className="w-3.5 h-3.5 stroke-[2.5]" />
          Create
          <ChevronDown className="w-3.5 h-3.5 ml-0.5" />
        </button>

        {showCreateMenu && (
          <div className="absolute left-2.5 right-2.5 top-[46px] z-30 rounded-lg bg-[#161B26] border border-slate-700 shadow-xl py-1 text-xs">
            <button
              type="button"
              onClick={() => openCreator("file", "")}
              className="w-full px-3 py-1.5 text-left hover:bg-slate-800 text-slate-200 flex items-center gap-2 cursor-pointer"
            >
              <FilePlus2 className="w-3.5 h-3.5 text-cyan-400" />
              New Smart Contract (`.gno`)
            </button>
            <button
              type="button"
              onClick={() => openCreator("file", "realms")}
              className="w-full px-3 py-1.5 text-left hover:bg-slate-800 text-slate-200 flex items-center gap-2 cursor-pointer"
            >
              <FileCode2 className="w-3.5 h-3.5 text-emerald-400" />
              New Realm in `realms/`
            </button>
            <button
              type="button"
              onClick={() => openCreator("folder", "")}
              className="w-full px-3 py-1.5 text-left hover:bg-slate-800 text-slate-200 flex items-center gap-2 cursor-pointer"
            >
              <FolderPlus className="w-3.5 h-3.5 text-amber-400" />
              New Folder
            </button>
          </div>
        )}
      </div>

      {/* Hierarchical Folder & File Tree */}
      <div className="flex-1 overflow-y-auto px-1.5 py-2 space-y-0.5">
        {/* Root Workspace Header */}
        <div
          onClick={() => setWorkspaceOpen((p) => !p)}
          className="group flex items-center justify-between px-1.5 py-1 rounded-md hover:bg-slate-800/50 cursor-pointer select-none"
        >
          <div className="flex items-center gap-1.5 min-w-0">
            {workspaceOpen ? (
              <ChevronDown className="w-3.5 h-3.5 text-slate-400 shrink-0" />
            ) : (
              <ChevronRight className="w-3.5 h-3.5 text-slate-400 shrink-0" />
            )}
            <FolderOpen className="w-3.5 h-3.5 text-cyan-400 shrink-0" />
            <span className="text-[11.5px] font-bold tracking-wide text-slate-200 truncate">
              realmforge_workspace
            </span>
          </div>
          <span className="text-[9.5px] px-1.5 py-0.5 rounded bg-slate-800 text-slate-400 font-mono">
            v0.9
          </span>
        </div>

        {workspaceOpen && (
          <div className="space-y-0.5">
            {createMode?.parentPath === "" && renderInlineCreator(1)}
            {renderNodes(tree, 1)}
          </div>
        )}

        {/* Collapsible Live Onyx-1 Presets */}
        <div className="mt-4 pt-3 border-t border-slate-800/80 px-1.5 space-y-1.5">
          <button
            type="button"
            onClick={() => setShowPresets((p) => !p)}
            className="w-full flex items-center justify-between text-[10.5px] font-bold uppercase tracking-wider text-slate-500 hover:text-slate-300 cursor-pointer"
          >
            <span>Quick Load Onyx-1 Contracts</span>
            {showPresets ? (
              <ChevronDown className="w-3.5 h-3.5" />
            ) : (
              <ChevronRight className="w-3.5 h-3.5" />
            )}
          </button>

          {showPresets &&
            [
              { label: "GRC20 Factory (defi)", path: "gno.land/r/demo/defi/grc20factory" },
              { label: "Wrapped GNOT ($wugnot)", path: "gno.land/r/gnoland/wugnot" },
              { label: "GRC20 Token Registry", path: "gno.land/r/nt/grc20reg/v0" },
            ].map((preset) => (
              <button
                key={preset.path}
                type="button"
                onClick={() => onRunInspect(preset.path)}
                className="w-full text-left px-2.5 py-1.5 rounded-lg bg-[#0D1117] hover:bg-slate-800/80 border border-slate-800 text-[11px] text-slate-300 transition cursor-pointer"
              >
                <div className="font-semibold text-cyan-300">{preset.label}</div>
                <div className="text-[10px] text-slate-500 font-mono truncate">{preset.path}</div>
              </button>
            ))}
        </div>
      </div>
    </div>
  );
}
