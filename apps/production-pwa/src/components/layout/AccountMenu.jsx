import { Bell, CircleHelp, Info, LogOut, ShieldCheck, UserRound } from "lucide-react";
import UserAvatar from "../common/UserAvatar";

export default function AccountMenu({ user, unreadCount = 0, onOpenProfile, onOpenNotifications, onHelp, onAbout, onLogout }) {
  return (
    <details className="relative">
      <summary className="flex h-10 w-10 cursor-pointer list-none items-center justify-center rounded-full ring-2 ring-white shadow-sm [&::-webkit-details-marker]:hidden">
        <UserAvatar user={user} className="h-10 w-10 text-sm" />
      </summary>
      <div className="absolute right-0 top-12 z-50 w-64 overflow-hidden rounded-2xl border border-[#E5EBF1] bg-white p-2 text-[#101D2E] shadow-[0_12px_35px_rgba(15,35,61,0.16)]">
        <div className="border-b border-[#F0F4F8] px-3 py-2">
          <p className="truncate text-sm font-bold">{user?.fullName}</p>
          <p className="truncate text-[11px] text-[#5E6D7E]">@{user?.username} · {user?.role}</p>
        </div>
        <button type="button" onClick={onOpenProfile} className="flex w-full items-center gap-2 rounded-xl px-3 py-2.5 text-left text-xs font-semibold hover:bg-[#F2F5F7]"><UserRound size={15} /> My Profile</button>
        <button type="button" onClick={onOpenProfile} className="flex w-full items-center gap-2 rounded-xl px-3 py-2.5 text-left text-xs font-semibold hover:bg-[#F2F5F7]"><ShieldCheck size={15} /> Account Information</button>
        <button type="button" onClick={onOpenNotifications} className="flex w-full items-center justify-between rounded-xl px-3 py-2.5 text-left text-xs font-semibold hover:bg-[#F2F5F7]"><span className="flex items-center gap-2"><Bell size={15} /> Notification Info</span>{unreadCount > 0 && <span className="rounded-full bg-rose-100 px-1.5 py-0.5 text-[10px] text-rose-700">{unreadCount}</span>}</button>
        <button type="button" onClick={onHelp} className="flex w-full items-center gap-2 rounded-xl px-3 py-2.5 text-left text-xs font-semibold hover:bg-[#F2F5F7]"><CircleHelp size={15} /> Help &amp; Support</button>
        <button type="button" onClick={onAbout} className="flex w-full items-center gap-2 rounded-xl px-3 py-2.5 text-left text-xs font-semibold hover:bg-[#F2F5F7]"><Info size={15} /> About DreamSheep</button>
        <button type="button" onClick={onLogout} className="flex w-full items-center gap-2 rounded-xl px-3 py-2.5 text-left text-xs font-semibold text-rose-600 hover:bg-rose-50"><LogOut size={15} /> Logout</button>
      </div>
    </details>
  );
}
