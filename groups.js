/**
 * ============================================================================
 * MAPEAMENTO DE GRUPOS DO WHATSAPP (PARÂMETRO ?vip=)
 * ============================================================================
 * Edite este arquivo para visualizar, alterar ou adicionar grupos.
 *
 * Como funciona:
 *   - Sem parâmetro (linktree normal)  -> usa "default"
 *   - ?vip=1                           -> usa "1"
 *   - ?vip=2                           -> usa "2"
 *   - ?vip=<valor não listado>         -> usa "default"
 *
 * Para adicionar um novo grupo (ex: ?vip=3):
 *   1. Adicione uma nova linha abaixo, por exemplo:
 *        "3": "https://chat.whatsapp.com/SEU_LINK_AQUI",
 *   2. Salve e publique. O link /?vip=3 já apontará para o novo grupo.
 */
window.WHATSAPP_GROUPS = {
  default: "https://chat.whatsapp.com/LnWfZjvYDzX24B7n1EFX8d?s=sw&p=i&iam=2",
  "1": "https://chat.whatsapp.com/LnWfZjvYDzX24B7n1EFX8d?s=sw&p=i&iam=2",
  "2": "https://chat.whatsapp.com/Fl52pXYbUsn9veFHKq7Yku",
};
