const supabase = require('../config/supabase');

const TABLE = 'supplier_tracking';

const createTrackingRecord = async ({ supplier_id, purchase_id, purchase_datetime }) => {
    const { data: existingRow, error: fetchError } = await supabase
        .from(TABLE)
        .select('*, suppliers:supplier_id(name, company, email)')
        .eq('purchase_id', purchase_id)
        .maybeSingle();

    if (fetchError) throw fetchError;
    if (existingRow) return existingRow;

    const { data, error } = await supabase
        .from(TABLE)
        .insert([
            {
                supplier_id,
                purchase_id,
                purchase_datetime: purchase_datetime || new Date().toISOString()
            }
        ])
        .select('*, suppliers:supplier_id(name, company, email)')
        .single();

    if (error) throw error;
    return data;
};

const updateReceivedRecord = async ({ purchase_id, received_datetime }) => {
    const { data, error } = await supabase
        .from(TABLE)
        .update({
            received_datetime: received_datetime || new Date().toISOString()
        })
        .eq('purchase_id', purchase_id)
        .select('*, suppliers:supplier_id(name, company, email)')
        .single();

    if (error) throw error;
    return data;
};

const getTrackingRecords = async () => {
    const { data, error } = await supabase
        .from(TABLE)
        .select('*, suppliers:supplier_id(name, company, email), purchase_orders:purchase_id(po_number,status)')
        .order('purchase_datetime', { ascending: false });

    if (error) throw error;
    return data || [];
};

module.exports = {
    createTrackingRecord,
    updateReceivedRecord,
    getTrackingRecords
};
