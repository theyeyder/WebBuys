import { Router } from 'express';
import { login, estadoServidor } from '../controllers/auth.controller.js';
const router = Router();
router.get('/estado', estadoServidor);
router.post('/login', login);
export default router;
