import React from 'react';
import { ClipboardList, LayoutGrid, PackagePlus, ShoppingCart, Truck } from 'lucide-react';
import { playButtonClickSound } from '../utils/audio';
import { hasMobileMenuPermission, hasMenuPermission } from '../utils/menuPermissions';

const MobileBottomNav = ({
  currentUser, activeTab = '', onOpenMenu, onOpenSalesOrder, onOpenLoadingCheck, onOpenDeliveryOrder, onOpenLoadingRequest
}) => {
  const items = [
    { id: 'sales_order', label: '수주', icon: ShoppingCart, action: onOpenSalesOrder, perm: hasMobileMenuPermission(currentUser, '모바일_수주') },
    { id: 'loading_check', label: '상차', icon: Truck, action: onOpenLoadingCheck, perm: hasMobileMenuPermission(currentUser, '모바일_상차') },
    { id: 'delivery_order', label: '상차및배송', icon: ClipboardList, action: onOpenDeliveryOrder, perm: hasMobileMenuPermission(currentUser, '모바일_상차') || hasMenuPermission(currentUser, '수주목록') },
    { id: 'loading_request', label: '상차요청', icon: PackagePlus, action: onOpenLoadingRequest, perm: Boolean(currentUser && currentUser.role !== 'partner') },
    { id: 'menu', label: '메뉴', icon: LayoutGrid, action: onOpenMenu, perm: true },
  ].filter(item => item.perm);

  return (
    <nav className="mobile-bottom-nav" aria-label="빠른 업무 이동">
      {items.map(({ id, label, icon: Icon, action }) => {
        const active = activeTab === id;
        return (
          <button
            key={id}
            type="button"
            className="mob-nav-item"
            aria-current={active ? 'page' : undefined}
            onClick={() => {
              playButtonClickSound();
              action?.();
            }}
          >
            <span className="mob-nav-icon"><Icon aria-hidden="true" size={21} strokeWidth={2.2} /></span>
            <span>{label}</span>
          </button>
        );
      })}
    </nav>
  );
};

export default MobileBottomNav;
