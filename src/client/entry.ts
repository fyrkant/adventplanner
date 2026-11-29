import { Runtime } from 'foldkit'

import './styles.css'
import { Model, init, managedResources, subscriptions, update } from './main'
import { view } from './view'

const application = Runtime.makeApplication({
  Model,
  init,
  update,
  view,
  subscriptions,
  managedResources,
  container: document.getElementById('root'),
})

Runtime.run(application)
