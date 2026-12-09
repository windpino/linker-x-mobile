import React, { useMemo } from 'react';
import BulkEditor from './BulkEditor';
import { getProductWarehouseInitialStock } from '../utils/productStockUtils';
import { saveBundle, setLocalBundle, filterBundleListForCompany } from '../utils/bundleSyncManager';
import { canWriteBundle, prepareSessionScope } from '../auth/sessionScope';
import { withoutSecrets } from '../auth/sanitize';
import { persistProductsCollection } from '../utils/productSaveUtils';

const WarehouseInitialStockModal = ({
  products = [],
  setProducts,
  warehouses = [],
  categories = [],
  currentUser,
  onClose,
  onSaveAll
}) => {
  const columns = useMemo(() => {
    return [
      { field: 'categoryLarge', header: '대분류', type: 'string', width: 110, align: 'center', readOnly: true },
      { field: 'code', header: '품목코드', type: 'string', width: 110, align: 'center', readOnly: true },
      { field: 'name', header: '품목명', type: 'string', width: 220, align: 'left', readOnly: true },
      { field: 'spec', header: '규격', type: 'string', width: 100, align: 'center', readOnly: true },
      ...(warehouses || []).map(w => {
        const whName = typeof w === 'string' ? w : w.name;
        return {
          field: `wh_${whName}`,
          header: whName,
          type: 'number',
          width: 110,
          align: 'right'
        };
      }),
      { field: 'totalInitialStock', header: '총 기초재고', type: 'number', width: 120, align: 'right', readOnly: true }
    ];
  }, [warehouses]);

  const data = useMemo(() => {
    return (products || []).map(p => {
      const row = {
        ...p,
        id: p.id,
        code: p.code || '',
        name: p.name || '',
        spec: p.spec || '',
        categoryLarge: p.categoryLarge || '',
        categoryMedium: p.categoryMedium || '',
        categorySmall: p.categorySmall || ''
      };
      let total = 0;
      (warehouses || []).forEach(w => {
        const whName = typeof w === 'string' ? w : w.name;
        const stock = getProductWarehouseInitialStock(p, whName, warehouses);
        row[`wh_${whName}`] = Number(stock) || 0;
        total += (Number(stock) || 0);
      });
      row.totalInitialStock = total;
      return row;
    });
  }, [products, warehouses]);

  const handleSave = async (updatedRows, onProgress) => {
    if (onProgress) onProgress({ percent: 10, message: '기초재고 변경 데이터 분석 중...' });

    if (onSaveAll) {
      const batchStockMap = {};
      updatedRows.forEach(row => {
        const whStock = {};
        (warehouses || []).forEach(w => {
          const whName = typeof w === 'string' ? w : w.name;
          whStock[whName] = Number(row[`wh_${whName}`]) || 0;
        });
        batchStockMap[row.id] = whStock;
      });
      if (onProgress) onProgress({ percent: 50, message: '전체 데이터 적용 중...' });
      await onSaveAll(batchStockMap);
      if (onProgress) onProgress({ percent: 100, message: '저장 완료!' });
      return;
    }

    const companyId = currentUser?.companyId;
    const updatedMap = new Map();

    updatedRows.forEach(row => {
      const currentWhStock = {};
      (warehouses || []).forEach(w => {
        const whName = typeof w === 'string' ? w : w.name;
        currentWhStock[whName] = Number(row[`wh_${whName}`]) || 0;
      });
      const totalInitial = Object.values(currentWhStock).reduce((sum, v) => sum + (Number(v) || 0), 0);

      const orig = (products || []).find(p => String(p.id) === String(row.id)) || row;
      const updatedProd = withoutSecrets({
        ...orig,
        warehouseInitialStock: currentWhStock,
        initialStock: totalInitial,
        companyId,
        updatedAt: new Date().toISOString()
      });
      updatedMap.set(String(row.id), updatedProd);
    });

    if (onProgress) onProgress({ percent: 60, message: '서버(번들)에 기초재고 저장 중...' });
    const nextProducts = (products || []).map(p => updatedMap.get(String(p.id)) || p);
    const persistRes = await persistProductsCollection({
      companyId,
      nextProducts,
      setProducts,
      currentUser,
      saveBundleFn: saveBundle,
      setLocalBundleFn: setLocalBundle,
      canWriteBundleFn: canWriteBundle,
      prepareSessionScopeFn: prepareSessionScope,
      filterFn: filterBundleListForCompany,
      sanitizer: withoutSecrets
    });

    if (onProgress) onProgress({ percent: 100, message: persistRes.syncedRemotely ? '저장 완료!' : '로컬 저장 완료(서버 동기화 지연)' });
  };

  return (
    <BulkEditor
      type="warehouse_initial_stock"
      title="창고별 기초재고 일괄설정"
      columns={columns}
      data={data}
      categories={categories}
      warehouses={warehouses}
      onSave={handleSave}
      onClose={onClose}
      disableRowAddDelete={true}
    />
  );
};

export const BatchWarehouseInitialStockModal = WarehouseInitialStockModal;
export default WarehouseInitialStockModal;
