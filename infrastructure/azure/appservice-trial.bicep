targetScope = 'resourceGroup'

@description('Azure region for the one-day API trial.')
param location string = resourceGroup().location

@description('PostgreSQL administrator login used only to bootstrap this empty trial database.')
param postgresAdminLogin string

@secure()
@description('Generated PostgreSQL administrator password. Do not store in source control.')
param postgresAdminPassword string

@secure()
@description('Generated application signing secret. Do not store in source control.')
param appSecretKey string

@secure()
@description('Generated JWT signing secret. Do not store in source control.')
param jwtSecretKey string

@secure()
@description('Generated AES encryption secret. Do not store in source control.')
param aesEncryptionKey string

@description('Allowed frontend origins. Keep this limited to the intended Vercel site.')
param frontendOrigins array = [
  'https://anti-bots.vercel.app'
]

@description('One-time cleanup time in UTC; 18:00 UTC-05:00 on 26 November 2026.')
param cleanupAtUtc string = '2026-11-26T23:00:00Z'

var environmentName = 'trial'
var resourceToken = uniqueString(subscription().id, resourceGroup().id, location, environmentName)
var appName = 'azapp${resourceToken}'
var planName = 'azasp${resourceToken}'
var postgresName = 'azpg${resourceToken}'
var cleanupWorkflowName = 'azcln${resourceToken}'
var databaseName = 'streamshield'

resource appServicePlan 'Microsoft.Web/serverFarms@2024-11-01' = {
  name: planName
  location: location
  kind: 'linux'
  sku: {
    name: 'B1'
    tier: 'Basic'
    size: 'B1'
    family: 'B'
    capacity: 1
  }
  properties: {
    reserved: true
  }
}

resource postgres 'Microsoft.DBforPostgreSQL/flexibleServers@2025-08-01' = {
  name: postgresName
  location: location
  sku: {
    name: 'Standard_B1ms'
    tier: 'Burstable'
  }
  properties: {
    administratorLogin: postgresAdminLogin
    administratorLoginPassword: postgresAdminPassword
    version: '17'
    authConfig: {
      activeDirectoryAuth: 'Disabled'
      passwordAuth: 'Enabled'
      tenantId: subscription().tenantId
    }
    backup: {
      backupRetentionDays: 1
      geoRedundantBackup: 'Disabled'
    }
    highAvailability: {
      mode: 'Disabled'
    }
    network: {
      publicNetworkAccess: 'Enabled'
    }
    storage: {
      storageSizeGB: 32
    }
  }
}

resource database 'Microsoft.DBforPostgreSQL/flexibleServers/databases@2025-08-01' = {
  parent: postgres
  name: databaseName
  properties: {
    charset: 'UTF8'
    collation: 'en_US.utf8'
  }
}

resource webApp 'Microsoft.Web/sites@2024-11-01' = {
  name: appName
  location: location
  kind: 'app,linux'
  identity: {
    type: 'SystemAssigned'
  }
  properties: {
    serverFarmId: appServicePlan.id
    httpsOnly: true
    publicNetworkAccess: 'Enabled'
    siteConfig: {
      linuxFxVersion: 'PYTHON|3.11'
      appCommandLine: 'python -m uvicorn app.main:app --host 0.0.0.0 --port 8000'
      alwaysOn: true
      ftpsState: 'Disabled'
      minTlsVersion: '1.2'
      http20Enabled: true
      cors: {
        allowedOrigins: frontendOrigins
        supportCredentials: false
      }
    }
  }
}

resource webAppSettings 'Microsoft.Web/sites/config@2024-11-01' = {
  parent: webApp
  name: 'appsettings'
  properties: {
    APP_ENV: 'production'
    APP_DEBUG: 'false'
    APP_SECRET_KEY: appSecretKey
    JWT_SECRET_KEY: jwtSecretKey
    AES_ENCRYPTION_KEY: aesEncryptionKey
    APP_CORS_ORIGINS: join(frontendOrigins, ',')
    TRUSTED_HOSTS: '${appName}.azurewebsites.net'
    COOKIE_SECURE: 'true'
    PORT: '8000'
    DATABASE_URL: 'postgresql+asyncpg://${postgresAdminLogin}:${uriComponent(postgresAdminPassword)}@${postgres.properties.fullyQualifiedDomainName}:5432/${databaseName}?sslmode=require'
    SCM_DO_BUILD_DURING_DEPLOYMENT: 'true'
    ENABLE_ORYX_BUILD: 'true'
    EVENT_PIPELINE_ENABLED: 'false'
    EVENT_QUEUE_ENABLED: 'false'
    EVENT_REALTIME_PUBSUB_ENABLED: 'false'
    WEKA_JVM_EAGER_START: 'false'
  }
}

resource cleanupWorkflow 'Microsoft.Logic/workflows@2019-05-01' = {
  name: cleanupWorkflowName
  location: location
  identity: {
    type: 'SystemAssigned'
  }
  properties: {
    state: 'Enabled'
    definition: {
      '$schema': 'https://schema.management.azure.com/providers/Microsoft.Logic/schemas/2016-06-01/workflowdefinition.json#'
      contentVersion: '1.0.0.0'
      parameters: {}
      triggers: {
        DeleteTrialOnce: {
          type: 'Recurrence'
          recurrence: {
            frequency: 'Day'
            interval: 1
            startTime: cleanupAtUtc
            timeZone: 'UTC'
          }
        }
      }
      actions: {
        DeleteTrialResourceGroup: {
          type: 'Http'
          inputs: {
            method: 'DELETE'
            uri: '${environment().resourceManager}subscriptions/${subscription().subscriptionId}/resourcegroups/${resourceGroup().name}?api-version=2021-04-01'
            authentication: {
              type: 'ManagedServiceIdentity'
              audience: environment().resourceManager
            }
          }
          operationOptions: 'DisableAsyncPattern'
          runAfter: {}
        }
      }
      outputs: {}
    }
    parameters: {}
  }
}

resource cleanupRole 'Microsoft.Authorization/roleAssignments@2022-04-01' = {
  name: guid(resourceGroup().id, cleanupWorkflowName, 'trial-cleanup')
  properties: {
    roleDefinitionId: subscriptionResourceId(
      'Microsoft.Authorization/roleDefinitions',
      'b24988ac-6180-42a0-ab88-20f7382dd24c'
    )
    principalId: cleanupWorkflow.identity.principalId
    principalType: 'ServicePrincipal'
  }
}

@description('Public HTTPS API endpoint.')
output apiUrl string = 'https://${webApp.properties.defaultHostName}'

@description('App Service resource name.')
output appName string = webApp.name

@description('PostgreSQL server resource name.')
output postgresName string = postgres.name

@description('Managed PostgreSQL hostname.')
output postgresHost string = postgres.properties.fullyQualifiedDomainName

@description('One-time resource-group cleanup workflow name.')
output cleanupWorkflowName string = cleanupWorkflow.name
