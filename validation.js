// ============================================================
// AquaPro - Zod Input Validation
// Validates request bodies before they reach controllers
// ============================================================
const { z } = require('zod');

exports.validate = (schema) => (req, res, next) => {
    try {
        req.body = schema.parse(req.body);
        next();
    } catch (err) {
        const errors = err.issues?.map(e => ({ 
            field: e.path.join('.'), 
            message: e.message 
        })) || [];
        res.status(400).json({ 
            error: 'Validation failed', 
            details: errors 
        });
    }
};

exports.schemas = {
    // Registration — matches login.html form fields
    register: z.object({
        full_name: z.string().min(2).max(255),
        email: z.string().email(),
        phone_number: z.string().regex(/^[0-9-+() ]{10,20}$/),
        password: z.string().min(8, 'Password must be at least 8 characters'),
        barangay: z.string().min(2),
        address: z.string().min(5)
    }),

    // Login
    login: z.object({
        email: z.string().email(),
        password: z.string().min(1)
    }),

    // Create order (subscription.html)
    createOrder: z.object({
        customer_id: z.number().int().positive().optional(),
        items: z.array(z.object({
            product_id: z.number().int().positive(),
            quantity: z.number().int().min(1).max(100)
        })).min(1, 'At least one item required'),
        delivery_scheduled_at: z.string().optional(),
        time_slot: z.string().min(1),
        delivery_notes: z.string().max(500).optional().nullable(),
        order_type: z.enum(['on-demand', 'auto-refill']).optional(),
        frequency: z.enum(['Daily', 'Every 2 Days', 'Weekly', 'Biweekly', 'Monthly']).optional()
    }),

    // Update order status (admin-orders.html)
    updateOrderStatus: z.object({
        status: z.enum(['Pending', 'Confirmed', 'Out for Delivery', 'Delivered', 'Cancelled']),
        driver_id: z.number().int().positive().optional().nullable(),
        cancelled_reason: z.string().optional().nullable()
    }),

    // Assign driver (delivery-management.html)
    assignDriver: z.object({
        order_id: z.number().int().positive(),
        driver_id: z.number().int().positive()
    }),

    updateCheckpoint: z.object({
        checkpoint: z.enum(['picked_up', 'en_route', 'at_location', 'delivered']),
        notes: z.string().max(500).optional().nullable()
    }),

    reportIssue: z.object({
        order_id: z.number().int().positive().optional().nullable(),
        issue_type: z.string().trim().min(1).max(100).optional(),
        subject: z.string().trim().min(1).max(200).optional(),
        description: z.string().trim().min(1).max(5000).optional()
    }).refine(issue => issue.description || issue.subject, {
        message: 'Provide a subject or issue description.'
    }),

    updateIssue: z.object({
        status: z.enum(['Open', 'In Progress', 'Resolved', 'Closed']),
        resolution_notes: z.string().trim().max(5000).optional().nullable()
    }),

    logCall: z.object({
        customer_id: z.number().int().positive().optional().nullable(),
        phone_number: z.string().trim().max(30).optional().nullable(),
        order_id: z.number().int().positive().optional().nullable(),
        call_purpose: z.string().trim().max(100).optional(),
        call_notes: z.string().trim().max(5000).optional().nullable(),
        action_taken: z.string().trim().max(500).optional().nullable(),
        call_duration: z.number().int().min(0).max(86400).optional().nullable(),
        call_status: z.string().trim().min(1).max(50).optional()
    })
};