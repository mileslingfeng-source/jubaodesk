import React, { useEffect, useState, useCallback } from 'react';
import { motion, AnimatePresence } from 'framer-motion';
import {
  Plus,
  Search,
  Monitor,
  Zap,
  Trash2,
  Eye,
  EyeOff,
  X,
  FolderPlus,
  MoreHorizontal,
  FolderSync,
  ScanEye,
  Pencil,
  Copy,
} from 'lucide-react';
import { formatDeviceId } from './RemoteView';
import { PaginationBar } from './PaginationBar';
import type { BootstrapData, DeviceGroup, ManagedDevice, PaginationMeta } from '../types';

interface Props {
  data: BootstrapData;
  onToast: (msg: string) => void;
  onUnauthorized: () => void;
  onConnect: (id: string, mode: 'desktop' | 'file' | 'view', pwd?: string, alias?: string) => Promise<void>;
}

export function DevicesView({ data, onToast, onUnauthorized, onConnect }: Props) {
  const [devices, setDevices] = useState<ManagedDevice[]>([]);
  const [groups, setGroups] = useState<DeviceGroup[]>([]);
  const [search, setSearch] = useState('');
  const [filter, setFilter] = useState<'all' | 'online' | 'quick'>('all');
  const [groupFilter, setGroupFilter] = useState<string>('all');
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(10);
  const [pagination, setPagination] = useState<PaginationMeta>({ page: 1, pageSize: 10, total: 0, totalPages: 1 });
  const [openMenuId, setOpenMenuId] = useState<number | string | null>(null);

  // Add / Edit Device Modal (Fixed viewport-adaptive height)
  const [showAddModal, setShowAddModal] = useState(false);
  const [editingDevice, setEditingDevice] = useState<ManagedDevice | null>(null);
  const [addTab, setAddTab] = useState<'device' | 'group'>('device');
  const [devName, setDevName] = useState('');
  const [devGroup, setDevGroup] = useState('我的电脑');
  const [devId, setDevId] = useState('');
  const [devPwd, setDevPwd] = useState('');
  const [showDevPwd, setShowDevPwd] = useState(false);
  const [devDesc, setDevDesc] = useState('');
  const [newGroupName, setNewGroupName] = useState('');
  const [editingGroupId, setEditingGroupId] = useState<number | null>(null);
  const [editingGroupName, setEditingGroupName] = useState('');

  // Quick-Connect Password Prompt (when target has NO fixed password)
  const [pwdPromptDevice, setPwdPromptDevice] = useState<ManagedDevice | null>(null);
  const [oneTimePwd, setOneTimePwd] = useState('');

  const loadDevices = useCallback(async () => {
    const res = await window.jubaodesk.listDevices({
      page,
      pageSize,
      q: search,
      filter,
      group: groupFilter,
    });
    if (res.unauthorized) {
      onUnauthorized();
      return;
    }
    if (res.ok) {
      setDevices(res.devices);
      setGroups(res.groups);
      setPagination(res.pagination);
      if (res.groups.length > 0) setDevGroup((cur) => cur || res.groups[0].name);
    }
  }, [page, pageSize, search, filter, groupFilter, onUnauthorized]);

  useEffect(() => {
    loadDevices();
  }, [loadDevices, data.authUser]);

  // Close row menu when clicking outside
  useEffect(() => {
    const close = () => setOpenMenuId(null);
    window.addEventListener('click', close);
    return () => window.removeEventListener('click', close);
  }, []);

  const handleDeviceConnect = async (dev: ManagedDevice, mode: 'desktop' | 'file' | 'view' = 'desktop') => {
    if (dev.hasQuickAccess && dev.quickPassword) {
      await onConnect(dev.remoteId, mode, dev.quickPassword, dev.name);
      return;
    }
    setPwdPromptDevice(dev);
    setOneTimePwd('');
  };

  const openCreateModal = () => {
    setEditingDevice(null);
    setAddTab('device');
    setDevName('');
    setDevId('');
    setDevPwd('');
    setDevDesc('');
    setDevGroup(groups[0]?.name || '我的电脑');
    setShowAddModal(true);
  };

  const openEditModal = (dev: ManagedDevice) => {
    setEditingDevice(dev);
    setAddTab('device');
    setDevName(dev.name);
    setDevId(formatDeviceId(dev.remoteId));
    setDevPwd(dev.quickPassword || '');
    setDevDesc(dev.description || '');
    setDevGroup(dev.groupName || groups[0]?.name || '我的电脑');
    setShowAddModal(true);
  };

  const handleDeviceSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (editingDevice) {
      const grp = groups.find((g) => g.name === devGroup);
      const res = await window.jubaodesk.updateDevice(editingDevice.id, {
        name: devName,
        groupId: grp?.id ?? null,
        groupName: devGroup,
        quickPassword: devPwd,
        description: devDesc,
      });
      if (res.unauthorized) {
        setShowAddModal(false);
        onUnauthorized();
        return;
      }
      onToast(res.message);
      if (res.ok) {
        setShowAddModal(false);
        await loadDevices();
      }
      return;
    }

    const res = await window.jubaodesk.addDevice({
      name: devName,
      remoteId: devId,
      groupName: devGroup,
      quickPassword: devPwd,
      description: devDesc,
    });
    if (res.unauthorized) {
      setShowAddModal(false);
      onUnauthorized();
      return;
    }
    onToast(res.message);
    if (res.ok) {
      setShowAddModal(false);
      setPage(1);
      await loadDevices();
    }
  };

  const handleAddGroupSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const res = await window.jubaodesk.addGroup(newGroupName);
    if (res.unauthorized) {
      setShowAddModal(false);
      onUnauthorized();
      return;
    }
    onToast(res.message);
    if (res.ok) {
      setDevGroup(newGroupName.trim());
      setNewGroupName('');
      await loadDevices();
    }
  };

  const handleRenameGroup = async (g: DeviceGroup) => {
    const clean = editingGroupName.trim();
    if (!clean || clean === g.name) {
      setEditingGroupId(null);
      return;
    }
    const res = await window.jubaodesk.renameGroup(g.id, clean, g.name);
    if (res.unauthorized) {
      setShowAddModal(false);
      onUnauthorized();
      return;
    }
    onToast(res.message);
    setEditingGroupId(null);
    if (res.ok) {
      if (groupFilter === g.name) setGroupFilter(clean);
      await loadDevices();
    }
  };

  const handleDeleteGroup = async (g: DeviceGroup) => {
    const res = await window.jubaodesk.deleteGroup(g.id, g.name);
    if (res.unauthorized) {
      setShowAddModal(false);
      onUnauthorized();
      return;
    }
    onToast(res.message);
    if (res.ok) {
      if (groupFilter === g.name) setGroupFilter('all');
      await loadDevices();
    }
  };

  const handleAddThisPc = async () => {
    const res = await window.jubaodesk.addDevice({
      name: data.hostname || '本机电脑',
      remoteId: data.deviceId,
      groupName: groups[0]?.name || '我的电脑',
      quickPassword: data.quickAccessEnabled ? data.fixedPassword : '',
      description: '通过“一键添加本机”录入',
    });
    if (res.unauthorized) {
      onUnauthorized();
      return;
    }
    onToast(res.ok ? `已将本机「${data.hostname}」加入设备列表` : res.message);
    if (res.ok) {
      setPage(1);
      await loadDevices();
    }
  };

  const handleDelete = async (id: number | string) => {
    const res = await window.jubaodesk.deleteDevice(id);
    if (res.unauthorized) {
      onUnauthorized();
      return;
    }
    onToast('已移除远程设备');
    await loadDevices();
  };

  return (
    <div className="flex h-full flex-col overflow-hidden px-7 py-5">
      {/* Top Action & Filter Bar */}
      <div className="flex shrink-0 flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-3">
          <h2 className="text-[17px] font-semibold text-slate-900 dark:text-white">设备管理</h2>
          <div className="flex rounded-xl border border-slate-200 dark:border-white/[0.07] bg-slate-100/90 dark:bg-[#0B101C] p-0.5 text-[12px]">
            {[
              { key: 'all', label: '全部设备' },
              { key: 'online', label: '在线' },
              { key: 'quick', label: '快捷访问' },
            ].map((f) => (
              <button
                key={f.key}
                onClick={() => {
                  setFilter(f.key as 'all' | 'online' | 'quick');
                  setPage(1);
                }}
                className={`rounded-lg px-3 py-1 transition-colors ${
                  filter === f.key ? 'bg-white font-semibold text-blue-700 shadow-xs dark:bg-sky-500/20 dark:text-blue-600 dark:text-sky-300 dark:shadow-none' : 'text-slate-500 dark:text-slate-400 hover:text-slate-700 dark:text-slate-200'
                }`}
              >
                {f.label}
              </button>
            ))}
          </div>

          <select
            value={groupFilter}
            onChange={(e) => {
              setGroupFilter(e.target.value);
              setPage(1);
            }}
            aria-label="按分组筛选"
            className="h-8 rounded-xl border border-slate-200 dark:border-white/10 bg-slate-100/90 dark:bg-[#0B101C] px-3 text-[12px] text-slate-700 dark:text-slate-300 focus:border-blue-600 dark:focus:border-sky-400/60 focus:outline-none"
          >
            <option value="all">全部分组</option>
            {groups.map((g) => (
              <option key={g.id} value={g.name}>
                {g.name}
              </option>
            ))}
          </select>
        </div>

        <div className="flex items-center gap-2.5">
          <div className="relative">
            <Search className="pointer-events-none absolute top-1/2 left-3 h-3.5 w-3.5 -translate-y-1/2 text-slate-500" />
            <input
              value={search}
              onChange={(e) => {
                setSearch(e.target.value);
                setPage(1);
              }}
              placeholder="搜索设备名称 / ID / 分组"
              className="h-9 w-56 rounded-xl border border-slate-200 dark:border-white/10 bg-slate-100/90 dark:bg-[#0B101C] pr-3 pl-9 text-[12px] text-slate-900 dark:text-white placeholder:text-slate-500 focus:border-blue-600 dark:focus:border-sky-400/60 focus:outline-none"
            />
          </div>
          <button
            type="button"
            onClick={handleAddThisPc}
            className="inline-flex h-9 items-center gap-1.5 rounded-xl border border-blue-200 bg-blue-50 px-3 text-[12px] font-semibold text-blue-700 transition-colors hover:bg-blue-100 dark:border-sky-400/30 dark:bg-sky-500/15 dark:text-sky-300 dark:hover:bg-sky-500/25"
          >
            <Monitor className="h-3.5 w-3.5" />
            <span>添加本机</span>
          </button>
          <motion.button
            whileHover={{ scale: 1.02 }}
            whileTap={{ scale: 0.98 }}
            onClick={openCreateModal}
            className="inline-flex h-9 items-center gap-1.5 rounded-xl bg-gradient-to-r from-sky-500 to-blue-600 px-4 text-[12px] font-semibold text-white shadow-lg hover:from-sky-400 hover:to-blue-500"
          >
            <Plus className="h-4 w-4" />
            <span>添加设备</span>
          </motion.button>
        </div>
      </div>

      {/* Main Professional Paginated Table with Fixed Headers & Action Dropdown Menu */}
      <div className="mt-4 flex flex-1 flex-col overflow-hidden rounded-2xl border border-slate-200 dark:border-white/[0.07] bg-white dark:bg-[#0D1322]">
        <div className="flex-1 overflow-auto">
          <table className="w-full text-left text-[12px]">
            <thead className="sticky top-0 z-10 border-b border-slate-200 dark:border-white/[0.07] bg-white dark:bg-[#11192B] text-[11px] font-medium text-slate-500 dark:text-slate-400">
              <tr>
                <th className="px-4 py-3">设备名称</th>
                <th className="px-4 py-3">JubaoDesk ID</th>
                <th className="px-4 py-3">所属分组</th>
                <th className="px-4 py-3">快捷访问</th>
                <th className="px-4 py-3">状态</th>
                <th className="px-4 py-3 text-right">操作</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 dark:divide-white/[0.04]">
              {/* Pinned Current Device Row on Page 1 when unfiltered */}
              {page === 1 && !search && groupFilter === 'all' && (
                <tr className="bg-sky-500/[0.04]">
                  <td className="px-4 py-3">
                    <div className="flex items-center gap-2.5">
                      <Monitor className="h-4 w-4 shrink-0 text-emerald-400" />
                      <span className="font-semibold text-slate-900 dark:text-white">{data.hostname}</span>
                      <span className="rounded bg-blue-100 px-1.5 py-0.5 text-[10px] font-semibold text-blue-700 dark:bg-sky-500/20 dark:text-blue-600 dark:text-sky-300">此设备</span>
                    </div>
                  </td>
                  <td className="px-4 py-3 font-mono text-slate-700 dark:text-slate-300">{formatDeviceId(data.deviceId)}</td>
                  <td className="px-4 py-3 text-slate-500 dark:text-slate-400">本机</td>
                  <td className="px-4 py-3">
                    <span className="text-[11px] text-slate-500 dark:text-slate-400">
                      {data.quickAccessEnabled ? '固定密码已开启' : '随机密码'}
                    </span>
                  </td>
                  <td className="px-4 py-3">
                    <span className="rounded-full bg-emerald-50 px-2.5 py-0.5 text-[10px] font-semibold text-emerald-700 dark:bg-emerald-500/15 dark:text-emerald-300">
                      在线
                    </span>
                  </td>
                  <td className="px-4 py-3 text-right text-[11px] text-slate-500">当前主机</td>
                </tr>
              )}

              {devices.length === 0 ? (
                <tr>
                  <td colSpan={6} className="px-4 py-14 text-center text-slate-500">
                    暂无远程托管设备，点击右上角「+ 添加设备」快速录入
                  </td>
                </tr>
              ) : (
                devices.map((dev) => (
                  <tr key={dev.id} className="transition-colors hover:bg-slate-50 dark:hover:bg-slate-50 dark:bg-white/[0.03]">
                    <td className="px-4 py-3">
                      <div className="flex items-center gap-2.5">
                        <Monitor className="h-4 w-4 shrink-0 text-blue-600 dark:text-sky-400" />
                        <div>
                          <div className="font-medium text-slate-900 dark:text-white">{dev.name}</div>
                          {dev.description && <div className="max-w-[200px] truncate text-[11px] text-slate-500">{dev.description}</div>}
                        </div>
                      </div>
                    </td>
                    <td className="px-4 py-3 font-mono text-slate-700 dark:text-slate-300">{formatDeviceId(dev.remoteId)}</td>
                    <td className="px-4 py-3">
                      <span className="rounded-md bg-slate-100 dark:bg-white/[0.05] px-2 py-0.5 text-[11px] text-slate-700 dark:text-slate-300">
                        {dev.groupName || '未分组'}
                      </span>
                    </td>
                    <td className="px-4 py-3">
                      {dev.hasQuickAccess ? (
                        <span className="inline-flex items-center gap-1 rounded-full bg-emerald-50 px-2 py-0.5 text-[10px] font-semibold text-emerald-700 dark:bg-emerald-500/15 dark:text-emerald-300">
                          <Zap className="h-2.5 w-2.5" />
                          一键免密
                        </span>
                      ) : (
                        <span className="text-[11px] text-slate-500">每次输密</span>
                      )}
                    </td>
                    <td className="px-4 py-3">
                      <span
                        className={`rounded-full px-2.5 py-0.5 text-[10px] font-medium ${
                          dev.isOnline ? 'bg-emerald-50 text-emerald-700 dark:bg-emerald-500/15 dark:text-emerald-300' : 'bg-slate-100 dark:bg-white/[0.06] text-slate-500 dark:text-slate-400'
                        }`}
                      >
                        {dev.isOnline ? '在线' : '离线'}
                      </span>
                    </td>
                    <td className="px-4 py-3 text-right">
                      <div className="relative inline-flex items-center gap-1.5">
                        <button
                          onClick={() => handleDeviceConnect(dev, 'desktop')}
                          className="rounded-lg bg-blue-600 px-3 py-1 text-[11px] font-semibold text-slate-900 dark:text-white transition-colors hover:bg-blue-700 dark:bg-sky-500/20 dark:text-blue-600 dark:text-sky-300 dark:hover:bg-sky-500/30"
                        >
                          {dev.hasQuickAccess ? '快速连接' : '连接'}
                        </button>

                        {/* Compact Action Dropdown Menu (收拢多余操作项) */}
                        <button
                          onClick={(e) => {
                            e.stopPropagation();
                            setOpenMenuId((cur) => (cur === dev.id ? null : dev.id));
                          }}
                          aria-label="更多操作"
                          className="rounded-lg border border-slate-200 dark:border-white/10 bg-slate-50 dark:bg-white/[0.03] p-1 text-slate-500 dark:text-slate-400 transition-colors hover:bg-slate-100 dark:hover:bg-white/[0.08] hover:text-slate-900 dark:hover:text-white"
                        >
                          <MoreHorizontal className="h-4 w-4" />
                        </button>

                        <AnimatePresence>
                          {openMenuId === dev.id && (
                            <motion.div
                              initial={{ opacity: 0, scale: 0.95, y: 4 }}
                              animate={{ opacity: 1, scale: 1, y: 0 }}
                              exit={{ opacity: 0, scale: 0.95, y: 4 }}
                              transition={{ duration: 0.12 }}
                              onClick={(e) => e.stopPropagation()}
                              className="absolute top-full right-0 z-30 mt-1.5 w-40 overflow-hidden rounded-xl border border-slate-200 dark:border-white/12 bg-white dark:bg-[#11192B] p-1 text-left shadow-2xl"
                            >
                              <button
                                onClick={() => {
                                  setOpenMenuId(null);
                                  handleDeviceConnect(dev, 'file');
                                }}
                                className="flex w-full items-center gap-2 rounded-lg px-2.5 py-2 text-[12px] text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-100 dark:bg-white/[0.06]"
                              >
                                <FolderSync className="h-3.5 w-3.5 text-blue-600 dark:text-sky-400" />
                                文件传输
                              </button>
                              <button
                                onClick={() => {
                                  setOpenMenuId(null);
                                  handleDeviceConnect(dev, 'view');
                                }}
                                className="flex w-full items-center gap-2 rounded-lg px-2.5 py-2 text-[12px] text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-100 dark:bg-white/[0.06]"
                              >
                                <ScanEye className="h-3.5 w-3.5 text-blue-600 dark:text-sky-400" />
                                仅查看屏幕
                              </button>
                              <button
                                onClick={() => {
                                  setOpenMenuId(null);
                                  openEditModal(dev);
                                }}
                                className="flex w-full items-center gap-2 rounded-lg px-2.5 py-2 text-[12px] text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-100 dark:bg-white/[0.06]"
                              >
                                <Pencil className="h-3.5 w-3.5 text-amber-400" />
                                编辑设备 / 密码
                              </button>
                              <button
                                onClick={async () => {
                                  setOpenMenuId(null);
                                  await window.jubaodesk.copy(dev.remoteId);
                                  onToast('已复制设备 ID');
                                }}
                                className="flex w-full items-center gap-2 rounded-lg px-2.5 py-2 text-[12px] text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-100 dark:bg-white/[0.06]"
                              >
                                <Copy className="h-3.5 w-3.5 text-slate-500 dark:text-slate-400" />
                                复制设备 ID
                              </button>
                              <div className="my-1 border-t border-slate-200/80 dark:border-white/[0.06]" />
                              <button
                                onClick={() => {
                                  setOpenMenuId(null);
                                  handleDelete(dev.id);
                                }}
                                className="flex w-full items-center gap-2 rounded-lg px-2.5 py-2 text-[12px] text-rose-300 hover:bg-rose-500/15"
                              >
                                <Trash2 className="h-3.5 w-3.5" />
                                删除设备
                              </button>
                            </motion.div>
                          )}
                        </AnimatePresence>
                      </div>
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>

        <PaginationBar
          pagination={pagination}
          onPageChange={(p) => setPage(p)}
          onPageSizeChange={(s) => {
            setPageSize(s);
            setPage(1);
          }}
        />
      </div>

      {/* Fixed-Height Add / Edit Remote Device Modal (Never jumps height across tabs!) */}
      <AnimatePresence>
        {showAddModal && (
          <motion.div
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            onClick={() => setShowAddModal(false)}
            className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/35 dark:bg-black/65 p-4 backdrop-blur-sm"
          >
            <motion.div
              initial={{ opacity: 0, scale: 0.95, y: 10 }}
              animate={{ opacity: 1, scale: 1, y: 0 }}
              exit={{ opacity: 0, scale: 0.95, y: 10 }}
              onClick={(e) => e.stopPropagation()}
              className="flex h-[min(520px,84vh)] w-full max-w-lg flex-col overflow-hidden rounded-2xl border border-slate-200 dark:border-white/10 bg-white dark:bg-[#11192B] shadow-2xl"
            >
              {/* Fixed Header */}
              <div className="flex shrink-0 items-center justify-between border-b border-slate-200 dark:border-white/[0.07] px-6 py-4">
                <h3 className="text-[15px] font-semibold text-slate-900 dark:text-white">
                  {editingDevice ? '编辑远程设备' : '添加远程设备'}
                </h3>
                <button
                  onClick={() => setShowAddModal(false)}
                  className="rounded-lg p-1.5 text-slate-500 dark:text-slate-400 hover:bg-slate-100 dark:hover:bg-white/[0.07] hover:text-slate-900 dark:hover:text-white"
                >
                  <X className="h-4 w-4" />
                </button>
              </div>

              {/* Modal Tabs */}
              {!editingDevice && (
                <div className="shrink-0 px-6 pt-4">
                  <div className="grid grid-cols-2 rounded-xl border border-slate-200 dark:border-white/[0.07] bg-slate-50 dark:bg-[#090E1A] p-1 text-[12px]">
                    <button
                      onClick={() => setAddTab('device')}
                      className={`rounded-lg py-1.5 font-medium transition-colors ${
                        addTab === 'device' ? 'bg-blue-50 text-blue-700 ring-1 ring-blue-200 dark:bg-sky-500/20 dark:text-blue-600 dark:text-sky-300 dark:ring-0' : 'text-slate-500 dark:text-slate-400 hover:text-slate-700 dark:text-slate-200'
                      }`}
                    >
                      通过 JubaoDesk ID
                    </button>
                    <button
                      onClick={() => setAddTab('group')}
                      className={`rounded-lg py-1.5 font-medium transition-colors ${
                        addTab === 'group' ? 'bg-blue-50 text-blue-700 ring-1 ring-blue-200 dark:bg-sky-500/20 dark:text-blue-600 dark:text-sky-300 dark:ring-0' : 'text-slate-500 dark:text-slate-400 hover:text-slate-700 dark:text-slate-200'
                      }`}
                    >
                      新建设备分组
                    </button>
                  </div>
                </div>
              )}

              {/* Scrollable Body */}
              {addTab === 'device' ? (
                <form id="device-modal-form" onSubmit={handleDeviceSubmit} className="flex-1 space-y-3.5 overflow-y-auto px-6 py-4">
                  <div className="grid grid-cols-2 gap-3">
                    <div>
                      <label className="mb-1 block text-[11px] text-slate-500 dark:text-slate-400">设备名称</label>
                      <input
                        required
                        value={devName}
                        onChange={(e) => setDevName(e.target.value)}
                        placeholder="例如：PC02 / 家里电脑"
                        className="h-10 w-full rounded-xl border border-slate-200 dark:border-white/10 bg-slate-50 dark:bg-[#090E1A] px-3 text-[13px] text-slate-900 dark:text-white focus:border-blue-600 dark:focus:border-sky-400/60 focus:outline-none"
                      />
                    </div>
                    <div>
                      <label className="mb-1 block text-[11px] text-slate-500 dark:text-slate-400">所属分组</label>
                      <select
                        value={devGroup}
                        onChange={(e) => setDevGroup(e.target.value)}
                        className="h-10 w-full rounded-xl border border-slate-200 dark:border-white/10 bg-slate-50 dark:bg-[#090E1A] px-3 text-[13px] text-slate-900 dark:text-white focus:border-blue-600 dark:focus:border-sky-400/60 focus:outline-none"
                      >
                        {groups.map((g) => (
                          <option key={g.id} value={g.name}>
                            {g.name}
                          </option>
                        ))}
                      </select>
                    </div>
                  </div>

                  <div className="grid grid-cols-2 gap-3">
                    <div>
                      <label className="mb-1 block text-[11px] text-slate-500 dark:text-slate-400">设备上的 JubaoDesk ID</label>
                      <input
                        required
                        disabled={Boolean(editingDevice)}
                        value={devId}
                        onChange={(e) => setDevId(formatDeviceId(e.target.value.replace(/\D/g, '').slice(0, 12)))}
                        placeholder="973 476 748"
                        className="h-10 w-full rounded-xl border border-slate-200 dark:border-white/10 bg-slate-50 dark:bg-[#090E1A] px-3 font-mono text-[13px] text-slate-900 dark:text-white focus:border-blue-600 dark:focus:border-sky-400/60 focus:outline-none disabled:opacity-50"
                      />
                    </div>
                    <div>
                      <label className="mb-1 block text-[11px] text-slate-500 dark:text-slate-400">密码（填写即开启一键快速连接）</label>
                      <div className="relative">
                        <input
                          type={showDevPwd ? 'text' : 'password'}
                          value={devPwd}
                          onChange={(e) => setDevPwd(e.target.value)}
                          placeholder="目标固定密码 (选填)"
                          className="h-10 w-full rounded-xl border border-slate-200 dark:border-white/10 bg-slate-50 dark:bg-[#090E1A] pr-9 pl-3 text-[13px] text-slate-900 dark:text-white focus:border-blue-600 dark:focus:border-sky-400/60 focus:outline-none"
                        />
                        <button
                          type="button"
                          onClick={() => setShowDevPwd((v) => !v)}
                          className="absolute top-1/2 right-2.5 -translate-y-1/2 text-slate-500 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white"
                        >
                          {showDevPwd ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
                        </button>
                      </div>
                    </div>
                  </div>

                  <div>
                    <label className="mb-1 block text-[11px] text-slate-500 dark:text-slate-400">描述备注</label>
                    <textarea
                      rows={4}
                      value={devDesc}
                      onChange={(e) => setDevDesc(e.target.value)}
                      placeholder="设备用途、位置或备注信息（选填）"
                      className="w-full resize-none rounded-xl border border-slate-200 dark:border-white/10 bg-slate-50 dark:bg-[#090E1A] p-3 text-[13px] text-slate-900 dark:text-white focus:border-blue-600 dark:focus:border-sky-400/60 focus:outline-none"
                    />
                  </div>
                </form>
              ) : (
                <div className="flex-1 space-y-4 overflow-y-auto px-6 py-5">
                  <form id="group-modal-form" onSubmit={handleAddGroupSubmit} className="flex gap-2">
                    <input
                      required
                      value={newGroupName}
                      onChange={(e) => setNewGroupName(e.target.value)}
                      placeholder="输入新分组名称，例如：上海办公室"
                      className="h-10 flex-1 rounded-xl border border-slate-200 dark:border-white/10 bg-slate-50 dark:bg-[#090E1A] px-3.5 text-[13px] text-slate-900 dark:text-white focus:border-blue-600 dark:focus:border-sky-400/60 focus:outline-none"
                    />
                    <button
                      type="submit"
                      className="inline-flex shrink-0 items-center gap-1.5 rounded-xl bg-[#2563EB] px-4 text-[12px] font-semibold text-white hover:bg-[#1D4ED8]"
                    >
                      <FolderPlus className="h-4 w-4" />
                      新建
                    </button>
                  </form>

                  <div className="space-y-2">
                    <div className="text-[11px] font-semibold text-slate-500 dark:text-slate-400">
                      已有分组（{groups.length}）
                    </div>
                    {groups.length === 0 ? (
                      <div className="rounded-xl border border-slate-200 dark:border-white/[0.07] py-8 text-center text-[12px] text-slate-400">
                        暂无自定义分组
                      </div>
                    ) : (
                      <div className="divide-y divide-slate-100 dark:divide-white/[0.06] overflow-hidden rounded-xl border border-slate-200 dark:border-white/[0.08]">
                        {groups.map((g) => (
                          <div key={g.id} className="flex items-center justify-between gap-2 bg-slate-50/70 dark:bg-[#090E1A] px-3.5 py-2.5">
                            {editingGroupId === g.id ? (
                              <input
                                autoFocus
                                value={editingGroupName}
                                onChange={(e) => setEditingGroupName(e.target.value)}
                                onKeyDown={(e) => {
                                  if (e.key === 'Enter') handleRenameGroup(g);
                                  if (e.key === 'Escape') setEditingGroupId(null);
                                }}
                                onBlur={() => handleRenameGroup(g)}
                                className="h-8 flex-1 rounded-lg border border-blue-500 bg-white dark:bg-[#11192B] px-2.5 text-[12px] text-slate-900 dark:text-white focus:outline-none"
                              />
                            ) : (
                              <span className="text-[13px] font-medium text-slate-800 dark:text-slate-200">{g.name}</span>
                            )}
                            <div className="flex items-center gap-1">
                              <button
                                type="button"
                                onClick={() => {
                                  setEditingGroupId(g.id);
                                  setEditingGroupName(g.name);
                                }}
                                title="重命名"
                                className="rounded-lg p-1.5 text-slate-400 hover:bg-slate-200/70 hover:text-blue-600 dark:hover:bg-white/[0.08] dark:hover:text-sky-300"
                              >
                                <Pencil className="h-3.5 w-3.5" />
                              </button>
                              <button
                                type="button"
                                onClick={() => handleDeleteGroup(g)}
                                title="删除分组"
                                className="rounded-lg p-1.5 text-slate-400 hover:bg-rose-50 hover:text-rose-600 dark:hover:bg-rose-500/15 dark:hover:text-rose-300"
                              >
                                <Trash2 className="h-3.5 w-3.5" />
                              </button>
                            </div>
                          </div>
                        ))}
                      </div>
                    )}
                  </div>
                </div>
              )}

              {/* Fixed Footer */}
              <div className="flex shrink-0 justify-end gap-2 border-t border-slate-200 dark:border-white/[0.07] bg-white dark:bg-[#0D1322] px-6 py-3.5">
                <button
                  type="button"
                  onClick={() => setShowAddModal(false)}
                  className="rounded-xl border border-slate-200 dark:border-white/10 px-4 py-2 text-[12px] text-slate-700 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-white/[0.06]"
                >
                  {addTab === 'device' ? '取消' : '完成'}
                </button>
                {addTab === 'device' && (
                  <button
                    type="submit"
                    form="device-modal-form"
                    className="rounded-xl bg-[#2563EB] px-6 py-2 text-[12px] font-semibold text-white hover:bg-[#1D4ED8]"
                  >
                    {editingDevice ? '保存修改' : '确认添加'}
                  </button>
                )}
              </div>
            </motion.div>
          </motion.div>
        )}
      </AnimatePresence>

      {/* One-time Password Prompt Modal */}
      <AnimatePresence>
        {pwdPromptDevice && (
          <motion.div
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            onClick={() => setPwdPromptDevice(null)}
            className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/35 dark:bg-black/65 backdrop-blur-sm"
          >
            <motion.form
              initial={{ opacity: 0, scale: 0.94 }}
              animate={{ opacity: 1, scale: 1 }}
              exit={{ opacity: 0, scale: 0.94 }}
              onClick={(e) => e.stopPropagation()}
              onSubmit={async (e) => {
                e.preventDefault();
                const target = pwdPromptDevice;
                setPwdPromptDevice(null);
                await onConnect(target.remoteId, 'desktop', oneTimePwd, target.name);
              }}
              className="w-full max-w-sm rounded-2xl border border-slate-200 dark:border-white/10 bg-white dark:bg-[#11192B] p-6 shadow-2xl"
            >
              <h3 className="text-[15px] font-semibold text-slate-900 dark:text-white">连接 {pwdPromptDevice.name}</h3>
              <p className="mt-1 text-[12px] text-slate-500 dark:text-slate-400">
                该设备尚未配置快捷访问固定密码，请输入对方的临时密码：
              </p>
              <input
                autoFocus
                type="password"
                value={oneTimePwd}
                onChange={(e) => setOneTimePwd(e.target.value)}
                placeholder="输入对方访问密码（留空则进入窗口输入）"
                className="mt-4 h-10 w-full rounded-xl border border-slate-200 dark:border-white/10 bg-slate-50 dark:bg-[#090E1A] px-3.5 text-[13px] text-slate-900 dark:text-white focus:border-blue-600 dark:focus:border-sky-400/60 focus:outline-none"
              />
              <div className="mt-5 flex justify-end gap-2">
                <button
                  type="button"
                  onClick={() => setPwdPromptDevice(null)}
                  className="rounded-xl border border-slate-200 dark:border-white/10 px-4 py-2 text-[12px] text-slate-700 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-100 dark:bg-white/[0.06]"
                >
                  取消
                </button>
                <button
                  type="submit"
                  className="rounded-xl bg-[#2563EB] px-5 py-2 text-[12px] font-semibold text-white hover:bg-[#1D4ED8]"
                >
                  立即连接
                </button>
              </div>
            </motion.form>
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  );
}
