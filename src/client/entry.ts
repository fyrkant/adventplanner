import { Runtime } from 'foldkit'

import './styles.css'
import { Model, init, subscriptions, update } from './main'
import { view } from './view'

const application = Runtime.makeApplication({
  Model,
  init,
  update,
  view,
  subscriptions,
  container: document.getElementById('root'),
})

Runtime.run(application)
