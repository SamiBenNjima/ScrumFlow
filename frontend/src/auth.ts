import Keycloak from 'keycloak-js'
import routes from '../../contracts/routes.json'

export const auth = new Keycloak({
  url: new URL(routes.identity).origin,
  realm: 'scrumflow',
  clientId: 'scrumflow-web',
})

export function logout() {
  return auth.logout({ redirectUri: window.location.origin + '/' })
}
