import { isMobileMenuVisible } from '../utils/mobileMenuCatalog';
import { hasMobileMenuPermission, hasMenuPermission } from '../utils/menuPermissions';
import React from 'react';
import { ArrowLeftRight, ClipboardList, LayoutGrid, ShoppingCart, Truck } from 'lucide-react';
import { playButtonClickSound } from '../utils/audio';

const MobileBottomNav = ({
  currentUser, activeTab = '', onOpenMenu, onOpenSalesOrder, onOpenLoadingCheck, onOpenDeliveryOrder, onOpenInventoryTransfer
}) => {
  const items = [
    { id: 'sales_order', label: '수주', icon: ShoppingCart, action: onOpenSalesOrder },
    { id: 'loading_check', label: '상차', icon: Truck, action: onOpenLoadingCheck },
    { id: 'delivery_order', label: '배송순서', icon: ClipboardList, action: onOpenDeliveryOrder },
    { id: 'inventory_transfer', label: '재고이동', icon: ArrowLeftRight, action: onOpenInventoryTransfer },
    { id: 'menu', label: '메뉴', icon: LayoutGrid, action: onOpenMenu },
  ];

  return (
    <nav className="mobile-bottom-nav" aria-label="빠른 업무 이동">
      {items.filter(item => {
        if (item.id === 'menu') return true;
        const names = { sales_order: '수주 등록', loading_check: '상차', delivery_order: '배송순서', inventory_transfer: '재고이동' };
        if (!isMobileMenuVisible(currentUser, names[item.id])) return false;
        if (item.id === 'delivery_order') return hasMobileMenuPermission(currentUser, '모바일_상차') || hasMenuPermission(currentUser, '수주목록');
        const perms = { sales_order: '모바일_수주', loading_check: '모바일_상차', inventory_transfer: '모바일_재고이동' };
        return hasMobileMenuPermission(currentUser, perms[item.id]);
      }).map(({ id, label, icon: Icon, action }) => {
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
